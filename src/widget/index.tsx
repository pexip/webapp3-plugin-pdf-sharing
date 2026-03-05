import ReactDOM from "react-dom/client";
import { ThemeProvider } from "@pexip/components";
import { ContentSharingWidget } from "./contentSharingWidget.";

const root = ReactDOM.createRoot(
  document.getElementById("root") as HTMLElement
);

root.render(
    <ThemeProvider colorScheme="light">
        <ContentSharingWidget />
    </ThemeProvider>
);
