import { Button } from "@pexip/components";
import "@pexip/components/dist/components.css";
import "@pexip/components/src/fonts.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { i18next, useTranslation } from "../utils/i18n";
import "./popout.scss";

// Configure PDF.js workerSrc based on environment
if (import.meta.env.DEV) {
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
} else {
  pdfjs.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.js";
}

/**
 * Message types for communication with the side panel.
 *
 * Side panel → Popout:
 *   load-pdf, set-page, set-scale
 *
 * Popout → Side panel:
 *   popout-ready, page-rendered, page-changed, scale-changed, popout-closed
 */

export const PopoutViewer = () => {
  const { t } = useTranslation();
  const [pdfFile, setPdfFile] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [hasCapture, setHasCapture] = useState(false);
  const [isPresenting, setIsPresenting] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [liveSharing, setLiveSharing] = useState(false);
  const [selection, setSelection] = useState<{
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [canScroll, setCanScroll] = useState({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const pageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfViewerRef = useRef<HTMLDivElement | null>(null);
  const selectionOverlayRef = useRef<HTMLDivElement | null>(null);
  const widgetWindowRef = useRef<MessageEventSource | null>(null);
  const widgetOriginRef = useRef<string>("");

  // Send message back to the side panel via postMessage
  const sendToSidePanel = useCallback((message: Record<string, unknown>) => {
    if (!widgetWindowRef.current || !widgetOriginRef.current) return;
    try {
      (widgetWindowRef.current as Window).postMessage(
        message,
        widgetOriginRef.current,
      );
    } catch {
      // Widget window may have been closed
    }
  }, []);

  // Listen for messages from the side panel via postMessage
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Only accept messages from the same origin
      if (event.origin !== window.location.origin) return;

      // On first message from widget, capture its window reference
      if (event.data?.type === "init" || !widgetWindowRef.current) {
        if (event.source) {
          widgetWindowRef.current = event.source;
          widgetOriginRef.current = event.origin;
        }
      }

      // Only accept messages from the known widget window
      if (event.source !== widgetWindowRef.current) return;

      const { type } = event.data;

      switch (type) {
        case "init":
          // Respond to handshake
          sendToSidePanel({ type: "popout-ready" });
          break;
        case "load-pdf":
          setPdfFile(event.data.pdfData);
          setPageNumber(1);
          break;
        case "set-page":
          setPageNumber(event.data.page);
          break;
        case "set-scale":
          setScale(event.data.scale);
          break;
        case "set-presenting-state":
          setIsPresenting(event.data.isPresenting);
          if (!event.data.isPresenting) {
            setLiveSharing(false);
          }
          break;
        case "share-result":
          setShareStatus(event.data.message);
          setTimeout(() => setShareStatus(null), 3000);
          break;
        case "set-language":
          if (event.data.language && event.data.language !== i18next.language) {
            i18next.changeLanguage(event.data.language);
          }
          break;
        case "widget-closed":
          window.close();
          break;
      }
    };

    window.addEventListener("message", handleMessage);

    // Listen for user-disconnect broadcast from the plugin
    const disconnectChannel = new BroadcastChannel(
      "pexip-pdf-sharing-disconnect",
    );
    disconnectChannel.onmessage = (evt) => {
      if (evt.data?.type === "user-disconnected") {
        window.close();
      }
    };

    // Notify before closing
    const handleBeforeUnload = () => {
      sendToSidePanel({ type: "popout-closed" });
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("message", handleMessage);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      disconnectChannel.close();
    };
  }, [sendToSidePanel]);

  const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
    setNumPages(numPages);
    setPageNumber(1);
  };

  // Capture the visible portion of the PDF canvas as JPEG and send to side panel
  const capturePageAsJpeg = useCallback(() => {
    const canvas = pageCanvasRef.current;
    const viewer = pdfViewerRef.current;

    if (canvas && viewer) {
      // The viewer div (.popout-viewer) is the scroll container (overflow: auto)
      const scrollX = viewer.scrollLeft;
      const scrollY = viewer.scrollTop;
      const viewerWidth = viewer.clientWidth;
      const viewerHeight = viewer.clientHeight;

      // The canvas may be offset within the viewer (e.g. centered by flexbox)
      const viewerRect = viewer.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();

      // Calculate visible overlap between viewport and canvas in CSS pixels
      // Use clientWidth/clientHeight to exclude scrollbar dimensions
      const visibleLeft = Math.max(0, viewerRect.left - canvasRect.left);
      const visibleTop = Math.max(0, viewerRect.top - canvasRect.top);
      const visibleRight = Math.min(
        canvas.offsetWidth,
        viewerRect.left + viewer.clientWidth - canvasRect.left,
      );
      const visibleBottom = Math.min(
        canvas.offsetHeight,
        viewerRect.top + viewer.clientHeight - canvasRect.top,
      );

      const visibleW = visibleRight - visibleLeft;
      const visibleH = visibleBottom - visibleTop;

      if (visibleW > 0 && visibleH > 0) {
        // Scale from CSS pixels to actual canvas pixels
        const scaleX = canvas.width / canvas.offsetWidth;
        const scaleY = canvas.height / canvas.offsetHeight;

        const cropX = visibleLeft * scaleX;
        const cropY = visibleTop * scaleY;
        const cropWidth = visibleW * scaleX;
        const cropHeight = visibleH * scaleY;

        const croppedCanvas = document.createElement("canvas");
        croppedCanvas.width = cropWidth;
        croppedCanvas.height = cropHeight;
        const ctx = croppedCanvas.getContext("2d");

        if (ctx) {
          ctx.drawImage(
            canvas,
            cropX,
            cropY,
            cropWidth,
            cropHeight,
            0,
            0,
            cropWidth,
            cropHeight,
          );

          const jpeg = croppedCanvas.toDataURL("image/jpeg", 1.0);
          setHasCapture(true);

          // Send cropped JPEG for sharing
          sendToSidePanel({
            type: "page-rendered",
            jpeg,
            pageNumber,
            numPages,
          });

          // Also send full-page thumbnail (no crop) for side panel preview
          const fullPageJpeg = canvas.toDataURL("image/jpeg", 1.0);
          sendToSidePanel({
            type: "thumbnail-rendered",
            jpeg: fullPageJpeg,
            pageNumber,
            numPages,
          });
        }
      }
    }
  }, [pageNumber, numPages, sendToSidePanel]);

  // Capture JPEG after page renders
  const onPageRenderSuccess = useCallback(() => {
    setTimeout(() => {
      capturePageAsJpeg();
    }, 100);
  }, [capturePageAsJpeg]);

  // Check which directions can be scrolled
  const updateCanScroll = useCallback(() => {
    const v = pdfViewerRef.current;
    if (!v) return;
    setCanScroll({
      up: v.scrollTop > 1,
      down: v.scrollTop + v.clientHeight < v.scrollHeight - 1,
      left: v.scrollLeft > 1,
      right: v.scrollLeft + v.clientWidth < v.scrollWidth - 1,
    });
  }, []);

  const scrollViewer = useCallback((dir: "up" | "down" | "left" | "right") => {
    const v = pdfViewerRef.current;
    if (!v) return;
    const step = 150;
    const map = {
      up: [0, -step],
      down: [0, step],
      left: [-step, 0],
      right: [step, 0],
    };
    v.scrollBy({ left: map[dir][0], top: map[dir][1], behavior: "smooth" });
  }, []);

  // Update capture and scroll indicators when scrolling
  useEffect(() => {
    const viewer = pdfViewerRef.current;
    if (viewer) {
      const handleScroll = () => {
        capturePageAsJpeg();
        updateCanScroll();
      };
      viewer.addEventListener("scroll", handleScroll, true);
      return () => viewer.removeEventListener("scroll", handleScroll, true);
    }
  }, [capturePageAsJpeg, updateCanScroll, pdfFile, pageNumber, scale]);

  // Recalculate scroll indicators on scale/page/resize changes
  useEffect(() => {
    const timer = setTimeout(updateCanScroll, 200);
    const handleResize = () => {
      updateCanScroll();
      capturePageAsJpeg();
    };
    window.addEventListener("resize", handleResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", handleResize);
    };
  }, [scale, pageNumber, pdfFile, updateCanScroll, capturePageAsJpeg]);

  // Local navigation synced back to side panel
  const goToPrevPage = () => {
    const newPage = Math.max(pageNumber - 1, 1);
    setPageNumber(newPage);
    sendToSidePanel({ type: "page-changed", page: newPage });
  };

  const goToNextPage = () => {
    const newPage = Math.min(pageNumber + 1, numPages || 1);
    setPageNumber(newPage);
    sendToSidePanel({ type: "page-changed", page: newPage });
  };

  // Zoom while preserving the viewport center position
  const applyZoom = useCallback(
    (newScale: number) => {
      const viewer = pdfViewerRef.current;
      if (viewer) {
        const centerFracX =
          (viewer.scrollLeft + viewer.clientWidth / 2) / viewer.scrollWidth;
        const centerFracY =
          (viewer.scrollTop + viewer.clientHeight / 2) / viewer.scrollHeight;

        setScale(newScale);
        sendToSidePanel({ type: "scale-changed", scale: newScale });

        // After re-render, restore the center point
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            viewer.scrollLeft =
              centerFracX * viewer.scrollWidth - viewer.clientWidth / 2;
            viewer.scrollTop =
              centerFracY * viewer.scrollHeight - viewer.clientHeight / 2;
          });
        });
      } else {
        setScale(newScale);
        sendToSidePanel({ type: "scale-changed", scale: newScale });
      }
    },
    [sendToSidePanel],
  );

  const zoomIn = () => {
    applyZoom(Math.min(scale + 0.2, 3.0));
  };

  const zoomOut = () => {
    applyZoom(Math.max(scale - 0.2, 0.5));
  };

  // Clear selection when page or scale changes
  useEffect(() => {
    setSelection(null);
  }, [pageNumber, scale]);

  // Mouse handlers for rectangle selection on the canvas
  const getCanvasRelativePos = useCallback((e: React.MouseEvent) => {
    const canvas = pageCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(e.clientX - rect.left, rect.width)),
      y: Math.max(0, Math.min(e.clientY - rect.top, rect.height)),
    };
  }, []);

  const onSelectionMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!isSelecting) return;
      e.preventDefault();
      const pos = getCanvasRelativePos(e);
      setSelection({ startX: pos.x, startY: pos.y, endX: pos.x, endY: pos.y });
      setIsDragging(true);
    },
    [isSelecting, getCanvasRelativePos],
  );

  const onSelectionMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!isDragging || !selection) return;
      const pos = getCanvasRelativePos(e);
      setSelection((prev) =>
        prev ? { ...prev, endX: pos.x, endY: pos.y } : null,
      );
    },
    [isDragging, selection, getCanvasRelativePos],
  );

  const onSelectionMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Capture selection area as JPEG and send to side panel for sharing
  const captureSelection = useCallback(() => {
    const canvas = pageCanvasRef.current;
    if (!canvas || !selection) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    const x = Math.min(selection.startX, selection.endX);
    const y = Math.min(selection.startY, selection.endY);
    const w = Math.abs(selection.endX - selection.startX);
    const h = Math.abs(selection.endY - selection.startY);

    if (w < 5 || h < 5) return; // Too small

    const cropX = x * scaleX;
    const cropY = y * scaleY;
    const cropW = w * scaleX;
    const cropH = h * scaleY;

    const croppedCanvas = document.createElement("canvas");
    // Upscale small selections to at least 1920px wide for sharp presentation
    const targetWidth = Math.max(cropW, 1920);
    const upscale = targetWidth / cropW;
    croppedCanvas.width = Math.round(cropW * upscale);
    croppedCanvas.height = Math.round(cropH * upscale);
    const ctx = croppedCanvas.getContext("2d");
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        canvas,
        cropX,
        cropY,
        cropW,
        cropH,
        0,
        0,
        croppedCanvas.width,
        croppedCanvas.height,
      );
      const jpeg = croppedCanvas.toDataURL("image/jpeg", 1.0);
      sendToSidePanel({
        type: "page-rendered",
        jpeg,
        pageNumber,
        numPages,
      });
    }
  }, [selection, pageNumber, numPages, sendToSidePanel]);

  // Get the selection rectangle in CSS pixels for the overlay
  const getSelectionRect = () => {
    if (!selection) return null;
    return {
      left: Math.min(selection.startX, selection.endX),
      top: Math.min(selection.startY, selection.endY),
      width: Math.abs(selection.endX - selection.startX),
      height: Math.abs(selection.endY - selection.startY),
    };
  };

  const selectionRect = getSelectionRect();
  const hasSelection =
    selectionRect && selectionRect.width > 5 && selectionRect.height > 5;

  const requestShare = () => {
    if (isSelecting && hasSelection) {
      // Share the selected area
      captureSelection();
      sendToSidePanel({ type: "request-share" });
    } else {
      // Share the visible viewport
      capturePageAsJpeg();
      sendToSidePanel({ type: "request-share" });
    }
  };

  const toggleSelectMode = () => {
    setIsSelecting((prev) => !prev);
    setSelection(null);
  };

  const requestStopPresentation = () => {
    sendToSidePanel({ type: "request-stop" });
  };

  return (
    <div className="popout-container">
      {pdfFile ? (
        <>
          <div className="popout-toolbar">
            <div className="nav-group">
              <Button onClick={goToPrevPage} disabled={pageNumber <= 1}>
                ◀ {t("prev")}
              </Button>
              <span className="page-info">
                {pageNumber} / {numPages || "?"}
              </span>
              <Button
                onClick={goToNextPage}
                disabled={pageNumber >= (numPages || 1)}
              >
                {t("next")} ▶
              </Button>
            </div>
            <div className="zoom-group">
              <Button onClick={zoomOut} disabled={scale <= 0.5}>
                −
              </Button>
              <span className="zoom-info">{Math.round(scale * 100)}%</span>
              <Button onClick={zoomIn} disabled={scale >= 3.0}>
                +
              </Button>
            </div>
            <div className="share-group">
              {/*          <Button onClick={toggleSelectMode}>
                 {isSelecting ? "✕ Cancel Select" : "⬚ Select Area"}
              </Button> */}
              <Button
                onClick={requestShare}
                disabled={isSelecting ? !hasSelection : !hasCapture}
              >
                {isSelecting && hasSelection
                  ? t("share_selection")
                  : t("share_snapshot")}
              </Button>
              <label className="mode-toggle">
                <input
                  type="checkbox"
                  checked={liveSharing}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setLiveSharing(val);
                    sendToSidePanel({
                      type: "set-live-sharing",
                      liveSharing: val,
                    });
                    // Immediately share when toggling live on
                    if (val) {
                      capturePageAsJpeg();
                      sendToSidePanel({ type: "request-share" });
                    }
                  }}
                />
                {t("live")}
              </label>
            </div>
          </div>

          <div className="viewer-wrapper">
            {shareStatus && (
              <div className="toast-notification">{shareStatus}</div>
            )}
            <div
              className={`popout-viewer ${isSelecting ? "selecting-mode" : ""}`}
              ref={pdfViewerRef}
              onMouseDown={onSelectionMouseDown}
              onMouseMove={onSelectionMouseMove}
              onMouseUp={onSelectionMouseUp}
              onMouseLeave={onSelectionMouseUp}
            >
              <div className="pdf-page-wrapper">
                <Document
                  file={pdfFile}
                  loading={t("loading_pdf")}
                  onLoadSuccess={onDocumentLoadSuccess}
                  onLoadError={(error) =>
                    console.error("Error loading PDF:", error)
                  }
                >
                  <Page
                    pageNumber={pageNumber}
                    scale={scale}
                    loading={t("loading_page")}
                    devicePixelRatio={Math.max(window.devicePixelRatio || 1, 2)}
                    canvasRef={pageCanvasRef}
                    onRenderSuccess={onPageRenderSuccess}
                  />
                </Document>
                {isSelecting && selectionRect && selectionRect.width > 0 && (
                  <div
                    className="selection-overlay"
                    ref={selectionOverlayRef}
                    style={{
                      left: selectionRect.left,
                      top: selectionRect.top,
                      width: selectionRect.width,
                      height: selectionRect.height,
                    }}
                  />
                )}
              </div>
            </div>
            {(canScroll.up ||
              canScroll.down ||
              canScroll.left ||
              canScroll.right) && (
              <div className="scroll-arrows-overlay">
                {canScroll.up && (
                  <button
                    className="scroll-arrow scroll-up"
                    onClick={() => scrollViewer("up")}
                    title={t("scroll_up")}
                  >
                    ▲
                  </button>
                )}
                {canScroll.down && (
                  <button
                    className="scroll-arrow scroll-down"
                    onClick={() => scrollViewer("down")}
                    title={t("scroll_down")}
                  >
                    ▼
                  </button>
                )}
                {canScroll.left && (
                  <button
                    className="scroll-arrow scroll-left"
                    onClick={() => scrollViewer("left")}
                    title={t("scroll_left")}
                  >
                    ◀
                  </button>
                )}
                {canScroll.right && (
                  <button
                    className="scroll-arrow scroll-right"
                    onClick={() => scrollViewer("right")}
                    title={t("scroll_right")}
                  >
                    ▶
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="popout-waiting">
          <div className="waiting-icon">📄</div>
          <h2>{t("waiting_for_pdf")}</h2>
          <p>{t("waiting_description")}</p>
        </div>
      )}
    </div>
  );
};
