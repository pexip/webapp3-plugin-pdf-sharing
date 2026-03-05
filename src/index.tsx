import { registerPlugin } from "@pexip/plugin-api";
import { getPluginPath, readConfiguration } from "./utils/config";
import { toolbarIcon } from "./toolbaricon";
import { logger } from "@pexip/plugin-api/dist/logger";

export const WIDGET_FILE = "widget.html";

const configuration = await readConfiguration();

const plugin = await registerPlugin({
  id: configuration?.plugin_id ?? "",
  version: 1,
});

const toolBarButton = await plugin.ui.addButton({
  position: "toolbar",
  icon: { custom: toolbarIcon },
  tooltip: "PDF Sharing",
});

const pluginPath = await getPluginPath();


const disconnectChannel = new BroadcastChannel("pexip-pdf-sharing-disconnect");

await plugin.events.userInitiatedDisconnect.add(() => {
  logger.info("User initiated disconnect, notifying widget to close popout.");
  disconnectChannel.postMessage({ type: "user-disconnected" });
});

const widget = await plugin.ui.addWidget({
  type: "sidePanel",
  title: "PDF Sharing",
  src: pluginPath + WIDGET_FILE,
});

toolBarButton.onClick.add(() => {
  void widget.toggle();
});
