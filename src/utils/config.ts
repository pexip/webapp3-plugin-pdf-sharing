import { MAX_PDF_SIZE_MB_DEFAULT } from "./constants";

export const CONFIG_PATH = "/config.json";


/**
 * Configuration interface
 * @property {string} plugin_path - The path to the plugin
 * @property {string} plugin_id - The ID of the plugin
 */
export interface Configuration {
  plugin_host: string;
  plugin_path: string;
  plugin_id: string;
  max_pdf_size_mb?: number;
}

/*
 * Read the configuration file
 * @returns - The configuration object
 */
export const readConfiguration = async (): Promise<
  Configuration | undefined
> => {
  try {
    const webPath = getWebPath();
    const response = await fetch(webPath + "/" + CONFIG_PATH);
    const configuration = (await response.json()) as Configuration;
    return configuration;
  } catch (error) {
    return undefined;
  }
};

/**
 * Get the web path
 * @returns - The web path
 */
const getWebPath = () => {
  const webUrl = window.location.href;
  const webPath = webUrl.substring(0, webUrl.lastIndexOf("/"));
  return webPath;
};

/**
 * Get the widget ID from the configuration
 * @returns - The widget ID
 */
export const getWidgetId = () => readConfiguration().then(config => config?.plugin_id || "example-widget");

export const getMaxPdfFileSize = () =>
  readConfiguration().then(config => (config?.max_pdf_size_mb ?? MAX_PDF_SIZE_MB_DEFAULT) * 1024 * 1024);

/**
 * Get the plugin path from the configuration.
 * If the configuration is not available, it defaults to the web path. 
 * @returns - The plugin path
 */
export const getPluginPath = () => readConfiguration().then(config => (config?.plugin_host || getWebPath()) + (config?.plugin_path || "/"));
