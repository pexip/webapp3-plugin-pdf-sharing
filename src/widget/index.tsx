import ReactDOM from "react-dom/client";
import { ThemeProvider } from "@pexip/components";
import { PdfSharingWidget } from "./pdfSharingWidget";

const root = ReactDOM.createRoot(
  document.getElementById("root") as HTMLElement
);

root.render(
    <ThemeProvider colorScheme="light">
        <PdfSharingWidget />
    </ThemeProvider>
);
