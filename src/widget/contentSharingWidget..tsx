import { Button } from "@pexip/components";
import "@pexip/components/dist/components.css";
import "@pexip/components/src/fonts.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { PluginWidget, registerWidget } from "@pexip/plugin-api";
import { getWidgetId, getPluginPath, getMaxPdfFileSize } from "../utils/config";
import { i18next, useTranslation, broadcastLanguageChange } from "../utils/i18n";
import "./widget.scss";

const POPOUT_FILE = "popout.html";

export const ContentSharingWidget = () => {
  const { t } = useTranslation();
  const [widget, setWidget] = useState<PluginWidget>();
  const [pdfFile, setPdfFile] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [_numPages, setNumPages] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [currentPageJpeg, setCurrentPageJpeg] = useState<string | null>(null);
  const [_thumbnailJpeg, setThumbnailJpeg] = useState<string | null>(null);
  const [lastSentJpeg, setLastSentJpeg] = useState<string | null>(null);
  const [participantUuid, setParticipantUuid] = useState<string>("");
  const [conferenceAlias, setConferenceAlias] = useState<string>("");
  const [isPresenting, setIsPresenting] = useState<boolean>(false);
  const [isNativePresenting, setIsNativePresenting] = useState(false);
  const [isPopoutOpen, setIsPopoutOpen] = useState(false);
  const [maxPdfFileSize, setMaxPdfFileSize] = useState<number>(50 * 1024 * 1024);
  const popoutWindowRef = useRef<Window | null>(null);
  const popoutOriginRef = useRef<string>("");
  const initIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shareJpegRef = useRef<() => Promise<void>>();
  const stopPresentationRef = useRef<() => Promise<void>>();
  const autoShareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPresentingRef = useRef(isPresenting);
  isPresentingRef.current = isPresenting;
  const liveSharingRef = useRef(false);

  // Close popout helper
  const closePopout = useCallback(() => {
    if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
      popoutWindowRef.current.close();
      popoutWindowRef.current = null;
      setIsPopoutOpen(false);
    }
  }, []);

  // Close popout when the parent window is closed or navigated away
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
        popoutWindowRef.current.postMessage({ type: "widget-closed" }, popoutOriginRef.current);
      }
      closePopout();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [closePopout]);

  // Register the widget
  useEffect(() => {
    const fetchWidget = async () => {
      const maxSize = await getMaxPdfFileSize();
      setMaxPdfFileSize(maxSize);

      const widget = await registerWidget({
        parentPluginId: await getWidgetId(),
      });

      const meListener = widget.events.me.add((event) => {
        setParticipantUuid(event.participant.uuid);
        setIsPresenting(event.participant.isPresenting || false);
      });

      const conferenceStatusListener = widget.events.authenticatedWithConference.add(
        (status) => {
          if (status.conferenceAlias) {
            setConferenceAlias(status.conferenceAlias);
          }
        },
      );

      const disconnectListener = widget.events.disconnected.add(() => {
        closePopout();
      });

      const languageSelectListener = widget.events.languageSelect.add(
        async (language) => {
          i18next.changeLanguage(language);
          broadcastLanguageChange(language);
        },
      );

      // Detect when user starts a regular (WebRTC) presentation
      const presentationListener =
        widget.events.presentationConnectionStateChange.add((state) => {
          const nativeActive = state.send === "connected";
          setIsNativePresenting(nativeActive);
          if (nativeActive) {
            // User started a native screen share — stop PDF sharing
            liveSharingRef.current = false;
            setLastSentJpeg(null);
            closePopout();
          }
        });

      setWidget(widget);

      return () => {
        if (widget) {
          widget.events.me.remove(meListener);
          widget.events.authenticatedWithConference.remove(conferenceStatusListener);
          widget.events.disconnected.remove(disconnectListener);
          widget.events.languageSelect.remove(languageSelectListener);
          widget.events.presentationConnectionStateChange.remove(
            presentationListener,
          );
        }
      };
    };
    fetchWidget();
  }, [closePopout]);

  // Listen for messages from the popout window via postMessage
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Only accept messages from the popout window
      if (event.source !== popoutWindowRef.current) return;

      const { type } = event.data;

      switch (type) {
        case "popout-ready":
          // Popout completed handshake — stop init pings
          if (initIntervalRef.current) {
            clearInterval(initIntervalRef.current);
            initIntervalRef.current = null;
          }
          // Send the current PDF if we have one
          if (pdfFile) {
            popoutWindowRef.current?.postMessage(
              { type: "load-pdf", pdfData: pdfFile }, popoutOriginRef.current,
            );
            popoutWindowRef.current?.postMessage(
              { type: "set-page", page: pageNumber }, popoutOriginRef.current,
            );
            popoutWindowRef.current?.postMessage(
              { type: "set-scale", scale }, popoutOriginRef.current,
            );
          }
          // Sync presenting state
          popoutWindowRef.current?.postMessage(
            { type: "set-presenting-state", isPresenting }, popoutOriginRef.current,
          );
          // Sync current language
          popoutWindowRef.current?.postMessage(
            { type: "set-language", language: i18next.language }, popoutOriginRef.current,
          );
          setIsPopoutOpen(true);
          break;
        case "popout-closed":
          setIsPopoutOpen(false);
          popoutWindowRef.current = null;
          break;
        case "page-rendered":
          // Receive cropped JPEG capture from popout (for sharing)
          setCurrentPageJpeg(event.data.jpeg);
          if (event.data.numPages) setNumPages(event.data.numPages);
          // Auto-share when presenting AND live sharing is on, throttled to 500ms
          if (isPresentingRef.current && liveSharingRef.current) {
            if (autoShareTimerRef.current)
              clearTimeout(autoShareTimerRef.current);
            autoShareTimerRef.current = setTimeout(() => {
              shareJpegRef.current?.();
            }, 100);
          }
          break;
        case "thumbnail-rendered":
          // Receive full-page thumbnail from popout (for preview)
          setThumbnailJpeg(event.data.jpeg);
          if (event.data.numPages) setNumPages(event.data.numPages);
          break;
        case "page-changed":
          // Popout navigated to a different page
          setPageNumber(event.data.page);
          break;
        case "scale-changed":
          // Popout changed zoom
          setScale(event.data.scale);
          break;
        case "request-share":
          // Popout requested a share — trigger it
          shareJpegRef.current?.();
          break;
        case "request-stop":
          // Popout requested stop presentation
          stopPresentationRef.current?.();
          break;
        case "set-live-sharing":
          liveSharingRef.current = event.data.liveSharing;
          break;
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
    };
  }, [pdfFile, pageNumber, scale, isPresenting]);

  // Sync isPresenting state to popout whenever it changes
  useEffect(() => {
    if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
      popoutWindowRef.current.postMessage(
        { type: "set-presenting-state", isPresenting }, popoutOriginRef.current,
      );
    }
    // When presentation is lost (e.g. another presentation started), clean up
    if (!isPresenting) {
      liveSharingRef.current = false;
      if (lastSentJpeg) {
        setLastSentJpeg(null);
        closePopout();
        widget?.ui.showToast({
          message: t("presentation_stopped"),
        });
      }
    }
  }, [isPresenting]);

  // Check popout window status periodically
  useEffect(() => {
    if (!isPopoutOpen) return;

    const interval = setInterval(() => {
      if (popoutWindowRef.current?.closed) {
        setIsPopoutOpen(false);
        popoutWindowRef.current = null;
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isPopoutOpen]);

  // Handle PDF file upload
  const handleFileUpload = useCallback(
    (file: File) => {
      if (file.size > maxPdfFileSize) {
        const maxMb = Math.round(maxPdfFileSize / 1024 / 1024);
        widget?.ui.showToast({
          message: t("file_too_large", { max: `${maxMb} MB` }),
        });
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result;
        if (result) {
          const pdfData = result as string;
          setPdfFile(pdfData);
          setPdfFileName(file.name);
          setPageNumber(1);
          widget?.ui.showToast({
            message: t("pdf_loaded", { name: file.name }),
          });

          // Send to popout if open
          if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
            popoutWindowRef.current.postMessage(
              { type: "load-pdf", pdfData }, popoutOriginRef.current,
            );
          }
        }
      };
      reader.readAsDataURL(file);
    },
    [widget, maxPdfFileSize],
  );

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file && file.type === "application/pdf") {
      handleFileUpload(file);
    }
    event.target.value = "";
  };

  // Open the popout viewer window, splitting screen left/right
  const openPopout = useCallback(async () => {
    if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
      popoutWindowRef.current.focus();
      return;
    }

    const screenW = window.screen.availWidth;
    const screenH = window.screen.availHeight;
    const screenLeft = window.screen.availLeft ?? 0;
    const screenTop = window.screen.availTop ?? 0;
    const halfW = Math.floor(screenW / 2);

    // Move the main app window to the left half
    try {
      const topWindow = window.top ?? window;
      topWindow.moveTo(screenLeft, screenTop);
      topWindow.resizeTo(halfW, screenH);
    } catch {
      // May be blocked by cross-origin restrictions in the iframe
    }

    const pluginPath = await getPluginPath();
    const popoutUrl = pluginPath + POPOUT_FILE + "?lng=" + encodeURIComponent(i18next.language);
    popoutOriginRef.current = new URL(popoutUrl).origin;

    // Open the popout on the right half
    const popout = window.open(
      popoutUrl,
      "pdf-viewer-popout",
      `width=${halfW},height=${screenH},left=${screenLeft + halfW},top=${screenTop},resizable=yes,scrollbars=yes`,
    );

    if (popout) {
      popoutWindowRef.current = popout;
      setIsPopoutOpen(true);

      // Start sending init pings until popout responds with "popout-ready"
      initIntervalRef.current = setInterval(() => {
        if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
          popoutWindowRef.current.postMessage({ type: "init" }, popoutOriginRef.current);
        } else {
          if (initIntervalRef.current) {
            clearInterval(initIntervalRef.current);
            initIntervalRef.current = null;
          }
        }
      }, 200);
    } else {
      widget?.ui.showToast({
        message: t("popup_blocked"),
      });
    }
  }, [widget]);

  // Send page/scale changes to popout via postMessage
  const sendToPopout = useCallback((message: Record<string, unknown>) => {
    if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
      popoutWindowRef.current.postMessage(message, popoutOriginRef.current);
    }
  }, []);

  // Share JPEG to presentation
  const shareJpeg = useCallback(async () => {
    if (currentPageJpeg) {
      await widget?.conference.sendRequest({
        method: "POST",
        path: "participants/" + participantUuid + "/take_floor",
        payload: { jpegs: true },
      });

      const response = await widget?.conference.sendRequest({
        method: "POST",
        path: "refresh_token",
        payload: {},
      });

      if (
        response?.data?.status === "success" &&
        response?.data?.result?.token
      ) {
        const token = response.data.result.token;

        const base64Data = currentPageJpeg.split(",")[1];
        const byteCharacters = atob(base64Data);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        const blob = new Blob([byteArray], { type: "image/jpeg" });

        const formData = new FormData();
        formData.append("frame", blob, `page-${pageNumber}.jpg`);

        try {
          const presentationResponse = await fetch(
            `${window.location.origin}/api/client/v2/conferences/${encodeURIComponent(conferenceAlias)}/presentation`,
            {
              method: "POST",
              headers: {
                Token: token,
              },
              body: formData,
            },
          );

          if (presentationResponse.ok) {
            const result = await presentationResponse.json();
            console.log("Presentation upload successful:", result);
            setLastSentJpeg(currentPageJpeg);
            sendToPopout({
              type: "share-result",
              message: t("page_shared_short", { page: pageNumber }),
            });
          } else {
            console.error(
              "Presentation upload failed:",
              presentationResponse.status,
            );
            widget?.ui.showToast({
              message: t("upload_failed", {
                status: presentationResponse.status,
              }),
            });
            sendToPopout({
              type: "share-result",
              message: t("upload_failed", {
                status: presentationResponse.status,
              }),
            });
          }
        } catch (error) {
          console.error("Error uploading presentation:", error);
          widget?.ui.showToast({
            message: t("upload_error"),
          });
          sendToPopout({ type: "share-result", message: t("upload_error") });
        }
      }
    }
  }, [currentPageJpeg, pageNumber, widget, participantUuid, conferenceAlias, sendToPopout]);

  const stopPresentation = useCallback(async () => {
    try {
      const response = await widget?.conference.sendRequest({
        method: "POST",
        path: "participants/" + participantUuid + "/release_floor",
        payload: {},
      });

      if (response?.data?.status === "success") {
        setLastSentJpeg(null);
        widget?.ui.showToast({
          message: t("presentation_stopped"),
        });
        sendToPopout({
          type: "share-result",
          message: t("presentation_stopped"),
        });
      } else {
        console.error("Failed to stop presentation:", response?.data);
        widget?.ui.showToast({
          message: t("stop_failed"),
        });
        sendToPopout({ type: "share-result", message: t("stop_failed") });
      }
    } catch (error) {
      console.error("Error stopping presentation:", error);
      widget?.ui.showToast({
        message: t("upload_error"),
      });
      sendToPopout({ type: "share-result", message: t("upload_error") });
    }
  }, [widget, participantUuid, sendToPopout]);

  // Keep refs in sync for the message handler
  shareJpegRef.current = shareJpeg;
  stopPresentationRef.current = stopPresentation;

  return (
    <div className="content-sharing-container">
      {isNativePresenting ? (
        <div className="native-presentation-banner">
          <p>{t("native_presentation_active")}</p>
        </div>
      ) : (
        <>
          <div className="file-input-wrapper">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf"
              onChange={handleFileChange}
              className="hidden-file-input"
            />
            <Button onClick={() => fileInputRef.current?.click()}>
              📁{t("choose_pdf")}
            </Button>
          </div>

          {pdfFile ? (
            <>
              <div className="pdf-status">
                <span className="file-name" title={pdfFileName}>
                  📄 {pdfFileName}
                </span>
              </div>

              <div className="popout-section">
                <Button onClick={openPopout}>
                  {isPopoutOpen ? `⬒ ${t("focus_viewer")}` : `⬒ ${t("open_viewer")}`}
                </Button>
                {isPopoutOpen && (
                  <span className="popout-status">{t("viewer_open")}</span>
                )}
              </div>

              <div className="stop-section">
                <Button onClick={stopPresentation} disabled={!isPresenting}>
                  {t("stop_presentation")}
                </Button>
              </div>

              {lastSentJpeg && (
                <div className="thumbnail-preview">
                  <span className="page-info">{t("last_shared")}</span>
                  <img
                    src={lastSentJpeg}
                    alt="Last shared content"
                    className="thumbnail-img"
                  />
                </div>
              )}
            </>
          ) : (
            <div className="no-pdf-message">
              <p>{t("upload_prompt")}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
};
