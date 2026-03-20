import { Button } from "@pexip/components";
import "@pexip/components/dist/components.css";
import "@pexip/components/src/fonts.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { PluginWidget, registerWidget } from "@pexip/plugin-api";
import { getWidgetId, getPluginPath } from "../utils/config";
import "./widget.scss";
import { logger } from "@pexip/plugin-api/dist/logger";

const POPOUT_FILE = "popout.html";

export const ContentSharingWidget = () => {
  const [widget, setWidget] = useState<PluginWidget>();
  const [pdfFile, setPdfFile] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [currentPageJpeg, setCurrentPageJpeg] = useState<string | null>(null);
  const [thumbnailJpeg, setThumbnailJpeg] = useState<string | null>(null);
  const [lastSentJpeg, setLastSentJpeg] = useState<string | null>(null);
  const [participantUuid, setParticipantUuid] = useState<string>("");
  const [isPresenting, setIsPresenting] = useState<boolean>(false);
  const [isPopoutOpen, setIsPopoutOpen] = useState(false);
  const popoutWindowRef = useRef<Window | null>(null);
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
      closePopout();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [closePopout]);

  // Register the widget
  useEffect(() => {
    const fetchWidget = async () => {
      const widget = await registerWidget({
        parentPluginId: await getWidgetId(),
      });

      const meListener = widget.events.me.add((event) => {
        setParticipantUuid(event.participant.uuid);
        setIsPresenting(event.participant.isPresenting || false);
      });

      const disconnectListener = widget.events.disconnected.add(() => {
        closePopout();
      });

      setWidget(widget);

      return () => {
        if (widget) {
          widget.events.me.remove(meListener);
          widget.events.disconnected.remove(disconnectListener);
        }
      };
    };
    fetchWidget();
  }, [closePopout]);

  // Listen for messages from the popout window
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const { type } = event.data;

      switch (type) {
        case "popout-ready":
          // Popout is ready — send the current PDF if we have one
          if (pdfFile) {
            popoutWindowRef.current?.postMessage(
              { type: "load-pdf", pdfData: pdfFile },
              "*",
            );
            // Also sync current page and scale
            popoutWindowRef.current?.postMessage(
              { type: "set-page", page: pageNumber },
              "*",
            );
            popoutWindowRef.current?.postMessage(
              { type: "set-scale", scale },
              "*",
            );
          }
          // Sync presenting state
          popoutWindowRef.current?.postMessage(
            { type: "set-presenting-state", isPresenting },
            "*",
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
    return () => window.removeEventListener("message", handleMessage);
  }, [pdfFile, pageNumber, scale, isPresenting]);

  // Sync isPresenting state to popout whenever it changes
  useEffect(() => {
    if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
      popoutWindowRef.current.postMessage(
        { type: "set-presenting-state", isPresenting },
        "*",
      );
    }
    // Disable live sharing when presentation is stopped
    if (!isPresenting) {
      liveSharingRef.current = false;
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
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result;
        if (result) {
          const pdfData = result as string;
          setPdfFile(pdfData);
          setPdfFileName(file.name);
          setPageNumber(1);
          widget?.ui.showToast({
            message: `PDF "${file.name}" loaded successfully!`,
          });

          // Send to popout if open
          if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
            popoutWindowRef.current.postMessage(
              { type: "load-pdf", pdfData },
              "*",
            );
          }
        }
      };
      reader.readAsDataURL(file);
    },
    [widget],
  );

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file && file.type === "application/pdf") {
      handleFileUpload(file);
    }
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
    const popoutUrl = pluginPath + POPOUT_FILE;

    // Open the popout on the right half
    const popout = window.open(
      popoutUrl,
      "pdf-viewer-popout",
      `width=${halfW},height=${screenH},left=${screenLeft + halfW},top=${screenTop},resizable=yes,scrollbars=yes`,
    );

    if (popout) {
      popoutWindowRef.current = popout;
      setIsPopoutOpen(true);
    } else {
      widget?.ui.showToast({
        message: "Could not open popout window. Please allow popups.",
      });
    }
  }, [widget]);

  // Send page/scale changes to popout
  const sendToPopout = useCallback((message: Record<string, unknown>) => {
    if (popoutWindowRef.current && !popoutWindowRef.current.closed) {
      popoutWindowRef.current.postMessage(message, "*");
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
            `${window.location.origin}/api/client/v2/conferences/meet.tim.wilking/presentation`,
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
            widget?.ui.showToast({
              message: `Page ${pageNumber} sent to presentation!`,
            });
            sendToPopout({
              type: "share-result",
              message: `Page ${pageNumber} shared!`,
            });
          } else {
            console.error(
              "Presentation upload failed:",
              presentationResponse.status,
            );
            widget?.ui.showToast({
              message: `Upload failed: ${presentationResponse.status}`,
            });
            sendToPopout({
              type: "share-result",
              message: `Upload failed: ${presentationResponse.status}`,
            });
          }
        } catch (error) {
          console.error("Error uploading presentation:", error);
          widget?.ui.showToast({
            message: `Upload error: ${error}`,
          });
          sendToPopout({ type: "share-result", message: `Upload error` });
        }
      }
    }
  }, [currentPageJpeg, pageNumber, widget, participantUuid, sendToPopout]);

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
          message: "Presentation stopped",
        });
        sendToPopout({ type: "share-result", message: "Presentation stopped" });
      } else {
        console.error("Failed to stop presentation:", response?.data);
        widget?.ui.showToast({
          message: "Failed to stop presentation",
        });
        sendToPopout({ type: "share-result", message: "Failed to stop" });
      }
    } catch (error) {
      console.error("Error stopping presentation:", error);
      widget?.ui.showToast({
        message: `Error: ${error}`,
      });
      sendToPopout({ type: "share-result", message: `Error: ${error}` });
    }
  }, [widget, participantUuid, sendToPopout]);

  // Keep refs in sync for the message handler
  shareJpegRef.current = shareJpeg;
  stopPresentationRef.current = stopPresentation;

  return (
    <div className="content-sharing-container">
      <div className="file-input-wrapper">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf"
          onChange={handleFileChange}
          className="hidden-file-input"
        />
        <Button onClick={() => fileInputRef.current?.click()}>
          📁 Choose PDF
        </Button>
      </div>

      {pdfFile && (
        <>
          <div className="pdf-status">
            <span className="file-name" title={pdfFileName}>
              📄 {pdfFileName}
            </span>
          </div>

          <div className="popout-section">
            <Button onClick={openPopout}>
              {isPopoutOpen ? "⬒ Focus Viewer" : "⬒ Open PDF Viewer"}
            </Button>
            {isPopoutOpen && (
              <span className="popout-status">Viewer open</span>
            )}
          </div>

          <div className="stop-section">
            <Button onClick={stopPresentation} disabled={!isPresenting}>
              Stop Presentation
            </Button>
          </div>

          {lastSentJpeg && (
            <div className="thumbnail-preview">
              <span className="page-info">Last Shared</span>
              <img
                src={lastSentJpeg}
                alt="Last shared content"
                className="thumbnail-img"
              />
            </div>
          )}
        </>
      )}

      {!pdfFile && (
        <div className="no-pdf-message">
          <p>Upload a PDF to get started</p>
        </div>
      )}
    </div>
  );
};
