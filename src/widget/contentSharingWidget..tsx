import { Button, Icon, IconTypes } from "@pexip/components";
import "@pexip/components/dist/components.css";
import "@pexip/components/src/fonts.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { PluginWidget, registerWidget } from "@pexip/plugin-api";
import { getWidgetId, getMaxPdfFileSize } from "../utils/config";
import { i18next, useTranslation, broadcastLanguageChange } from "../utils/i18n";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import "./widget.scss";

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfSource {
  id: string;
  data: string; // base64 data URL
}

interface SlideEntry {
  id: string;
  sourceId: string;
  pageNumber: number; // 1-indexed within its PDF
}

export const ContentSharingWidget = () => {
  const { t } = useTranslation();
  const [widget, setWidget] = useState<PluginWidget>();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pdfSources, setPdfSources] = useState<PdfSource[]>([]);
  const [slides, setSlides] = useState<SlideEntry[]>([]);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [currentPageJpeg, setCurrentPageJpeg] = useState<string | null>(null);
  const [lastSentJpeg, setLastSentJpeg] = useState<string | null>(null);
  const [participantUuid, setParticipantUuid] = useState<string>("");
  const [conferenceAlias, setConferenceAlias] = useState<string>("");
  const [isPresenting, setIsPresenting] = useState<boolean>(false);
  const [isNativePresenting, setIsNativePresenting] = useState(false);
  const [maxPdfFileSize, setMaxPdfFileSize] = useState<number>(50 * 1024 * 1024);
  const pageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const currentPageJpegRef = useRef<string | null>(null);
  const shareJpegRef = useRef<() => Promise<void>>();
  const stopPresentationRef = useRef<() => Promise<void>>();
  const autoShareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPresentingRef = useRef(isPresenting);
  isPresentingRef.current = isPresenting;

  useEffect(() => {
    const init = async () => {
      const maxSize = await getMaxPdfFileSize();
      setMaxPdfFileSize(maxSize);

      const w = await registerWidget({ parentPluginId: await getWidgetId() });

      const meListener = w.events.me.add((event) => {
        setParticipantUuid(event.participant.uuid);
        setIsPresenting(event.participant.isPresenting || false);
      });

      const conferenceStatusListener = w.events.authenticatedWithConference.add(
        (status) => { if (status.conferenceAlias) setConferenceAlias(status.conferenceAlias); }
      );

      const disconnectListener = w.events.disconnected.add(() => {
        setLastSentJpeg(null);
      });

      const languageSelectListener = w.events.languageSelect.add(async (language) => {
        i18next.changeLanguage(language);
        broadcastLanguageChange(language);
      });

      const presentationListener = w.events.presentationConnectionStateChange.add((state) => {
        const nativeActive = state.send === "connected";
        setIsNativePresenting(nativeActive);
        if (nativeActive) setLastSentJpeg(null);
      });

      setWidget(w);

      return () => {
        w.events.me.remove(meListener);
        w.events.authenticatedWithConference.remove(conferenceStatusListener);
        w.events.disconnected.remove(disconnectListener);
        w.events.languageSelect.remove(languageSelectListener);
        w.events.presentationConnectionStateChange.remove(presentationListener);
      };
    };
    init();
  }, []);

  // Toast when presentation is lost externally (another presenter took the floor)
  useEffect(() => {
    if (!isPresenting && lastSentJpeg) {
      setLastSentJpeg(null);
      widget?.ui.showToast({ message: t("presentation_stopped") });
    }
  }, [isPresenting]);

  const shareJpeg = useCallback(async () => {
    const jpeg = currentPageJpegRef.current;
    if (!jpeg) return;

    const slideLabel = currentSlideIndex + 1;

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

    if (response?.data?.status === "success" && response?.data?.result?.token) {
      const token = response.data.result.token;
      const base64Data = jpeg.split(",")[1];
      const byteCharacters = atob(base64Data);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      const blob = new Blob([byteArray], { type: "image/jpeg" });
      const formData = new FormData();
      formData.append("frame", blob, `slide-${slideLabel}.jpg`);

      try {
        const res = await fetch(
          `${window.location.origin}/api/client/v2/conferences/${encodeURIComponent(conferenceAlias)}/presentation`,
          { method: "POST", headers: { Token: token }, body: formData },
        );
        if (res.ok) {
          setLastSentJpeg(jpeg);
        } else {
          widget?.ui.showToast({ message: t("upload_failed", { status: res.status }) });
        }
      } catch {
        widget?.ui.showToast({ message: t("upload_error") });
      }
    }
  }, [currentSlideIndex, widget, participantUuid, conferenceAlias, t]);

  const stopPresentation = useCallback(async () => {
    try {
      const response = await widget?.conference.sendRequest({
        method: "POST",
        path: "participants/" + participantUuid + "/release_floor",
        payload: {},
      });
      if (response?.data?.status === "success") {
        setLastSentJpeg(null);
        widget?.ui.showToast({ message: t("presentation_stopped") });
      } else {
        widget?.ui.showToast({ message: t("stop_failed") });
      }
    } catch {
      widget?.ui.showToast({ message: t("upload_error") });
    }
  }, [widget, participantUuid, t]);

  shareJpegRef.current = shareJpeg;
  stopPresentationRef.current = stopPresentation;

  // Called when the off-screen capture page finishes rendering
  const onCurrentPageRenderSuccess = useCallback(() => {
    if (autoShareTimerRef.current) clearTimeout(autoShareTimerRef.current);
    autoShareTimerRef.current = setTimeout(() => {
      const canvas = pageCanvasRef.current;
      if (!canvas) return;
      const jpeg = canvas.toDataURL("image/jpeg", 0.9);
      currentPageJpegRef.current = jpeg;
      setCurrentPageJpeg(jpeg);
      if (isPresentingRef.current) {
        shareJpegRef.current?.();
      }
    }, 200);
  }, []);

  const handleFileUpload = useCallback(
    async (file: File) => {
      if (file.size > maxPdfFileSize) {
        const maxMb = Math.round(maxPdfFileSize / 1024 / 1024);
        widget?.ui.showToast({ message: t("file_too_large", { max: `${maxMb} MB` }) });
        return;
      }

      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(e.target!.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      // Use pdfjs to get page count without rendering
      const base64 = data.split(",")[1];
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const doc = await pdfjs.getDocument({ data: bytes }).promise;
      const numPages = doc.numPages;
      doc.destroy();

      const sourceId = crypto.randomUUID();
      const newSource: PdfSource = { id: sourceId, data };
      const newSlides: SlideEntry[] = Array.from({ length: numPages }, (_, i) => ({
        id: crypto.randomUUID(),
        sourceId,
        pageNumber: i + 1,
      }));

      setPdfSources((prev) => [...prev, newSource]);
      setSlides((prev) => [...prev, ...newSlides]);
      widget?.ui.showToast({ message: t("pdf_loaded", { name: file.name }) });
    },
    [widget, maxPdfFileSize, t],
  );

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file && file.type === "application/pdf") handleFileUpload(file);
    event.target.value = "";
  };

  const removeSlide = useCallback((id: string) => {
    setSlides((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      const next = prev.filter((s) => s.id !== id);

      setCurrentSlideIndex((curr) => {
        if (next.length === 0) return 0;
        if (curr >= next.length) return next.length - 1;
        if (idx < curr) return curr - 1;
        return curr;
      });

      // Remove source if no slides reference it anymore
      const removedSourceId = prev[idx]?.sourceId;
      if (removedSourceId && !next.some((s) => s.sourceId === removedSourceId)) {
        setPdfSources((sources) => sources.filter((src) => src.id !== removedSourceId));
      }

      return next;
    });
  }, []);

  const goToPrevSlide = () => setCurrentSlideIndex((i) => Math.max(i - 1, 0));
  const goToNextSlide = () => setCurrentSlideIndex((i) => Math.min(i + 1, slides.length - 1));

  const currentSlide = slides[currentSlideIndex];
  const currentSource = pdfSources.find((s) => s.id === currentSlide?.sourceId);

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
              📁 {t("choose_pdf")}
            </Button>
          </div>

          {slides.length > 0 ? (
            <>
              <div className="pdf-status">
                <span className="file-name">
                  📄 {slides.length} {slides.length === 1 ? "slide" : "slides"}
                </span>
              </div>

              {isPresenting && (
                <div className="presenting-section">
                  <div className="presenting-header">
                    <Button onClick={goToPrevSlide} disabled={currentSlideIndex <= 0}>
                      ◀
                    </Button>
                    <span className="page-info">
                      {currentSlideIndex + 1} / {slides.length}
                    </span>
                    <Button onClick={goToNextSlide} disabled={currentSlideIndex >= slides.length - 1}>
                      ▶
                    </Button>
                  </div>
                  {currentPageJpeg && (
                    <img
                      src={currentPageJpeg}
                      alt={`Slide ${currentSlideIndex + 1}`}
                      className="presenting-preview-img"
                    />
                  )}
                  <div className="stop-btn-wrapper">
                    <Button onClick={stopPresentation}>
                      {t("stop_presentation")}
                    </Button>
                  </div>
                </div>
              )}

              {/* Off-screen page for JPEG capture — must be inside a Document matching the current slide's PDF */}
              {currentSlide && currentSource && (
                <Document file={currentSource.data} loading={null}>
                  <div className="capture-hidden">
                    <Page
                      pageNumber={currentSlide.pageNumber}
                      width={560}
                      devicePixelRatio={2}
                      canvasRef={pageCanvasRef}
                      onRenderSuccess={onCurrentPageRenderSuccess}
                      renderAnnotationLayer={false}
                      renderTextLayer={false}
                    />
                  </div>
                </Document>
              )}

              {/* Thumbnail gallery — hidden while presenting */}
              {!isPresenting && (
                <>
                  <div className="pages-gallery">
                    {slides.map((slide, index) => {
                      const source = pdfSources.find((s) => s.id === slide.sourceId);
                      if (!source) return null;
                      return (
                        <div
                          key={slide.id}
                          className={`page-thumbnail${index === currentSlideIndex ? " active" : ""}`}
                          onClick={() => setCurrentSlideIndex(index)}
                        >
                          <Document file={source.data} loading={null}>
                            <Page
                              pageNumber={slide.pageNumber}
                              width={128}
                              devicePixelRatio={1}
                              renderAnnotationLayer={false}
                              renderTextLayer={false}
                              loading={null}
                            />
                          </Document>
                          <span className="thumbnail-number">{index + 1}</span>
                          <button
                            className="thumbnail-remove"
                            onClick={(e) => { e.stopPropagation(); removeSlide(slide.id); }}
                            tabIndex={-1}
                            title="Remove slide"
                          >
                            <Icon source={IconTypes.IconTrash} size="small" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="start-section">
                    <Button
                      variant="danger"
                      onClick={() => { setSlides([]); setPdfSources([]); setCurrentSlideIndex(0); }}
                    >
                      {t("remove_all_slides")}
                    </Button>
                    <Button
                      onClick={() => shareJpegRef.current?.()}
                      disabled={!currentPageJpeg}
                    >
                      {t("start_presentation")}
                    </Button>
                  </div>
                </>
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
