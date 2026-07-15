import { registerPlugin } from "@pexip/plugin-api";
import { getPluginPath, readConfiguration } from "./utils/config";
import { toolbarIcon } from "./toolbaricon";
import { logger } from "@pexip/plugin-api/dist/logger";
import { i18next, broadcastLanguageChange } from "./utils/i18n";

export const WIDGET_FILE = "widget.html";

const configuration = await readConfiguration();
let toolbarButton: any = null;

const plugin = await registerPlugin({
  id: configuration?.plugin_id ?? "",
  version: 1,
});

plugin.events.languageSelect.add(async (language) => {
  await i18next.changeLanguage(language).catch(logger.error);
  broadcastLanguageChange(language);
  if (toolbarButton) {
    toolbarButton.update({
      position: "toolbar",
      tooltip: i18next.t("tooltip"),
     icon: { custom: toolbarIcon },
    });
  }
});

toolbarButton = await plugin.ui.addButton({
  position: "toolbar",
  icon: { custom: toolbarIcon },
  tooltip: i18next.t("tooltip"),
});

const pluginPath = await getPluginPath();


const disconnectChannel = new BroadcastChannel("pexip-pdf-sharing-disconnect");

await plugin.events.userInitiatedDisconnect.add(() => {
  logger.info("User initiated disconnect, notifying widget to close popout.");
  disconnectChannel.postMessage({ type: "user-disconnected" });
});

const widget = await plugin.ui.addWidget({
  type: "sidePanel",
  title: i18next.t("title"),
  src: pluginPath + WIDGET_FILE,
});

toolbarButton.onClick.add(() => {
  void widget.toggle();
});

plugin.events.conferenceStatus.add(async (status) => {
  if (status.status.directMedia) {
    if (toolbarButton) {
      await toolbarButton.remove();
      toolbarButton = null;
    }
  } else {
    if (!toolbarButton) {
      toolbarButton = await plugin.ui.addButton({
        position: "toolbar",
        icon: { custom: toolbarIcon },
        tooltip: i18next.t("tooltip"),
      });
      toolbarButton.onClick.add(() => {
        void widget.toggle();
      });
    }
  }
});
