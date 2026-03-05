import ReactDOM from "react-dom/client";
import { ThemeProvider } from "@pexip/components";
import { PopoutViewer } from "./PopoutViewer";

const root = ReactDOM.createRoot(
  document.getElementById("root") as HTMLElement
);

root.render(
  <ThemeProvider colorScheme="light">
    <PopoutViewer />
  </ThemeProvider>
);
