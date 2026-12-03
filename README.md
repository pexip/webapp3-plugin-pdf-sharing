
# Webapp3 Plugin: Static Content Sharing

This plugin enables static content (PDF) sharing in Pexip Web App 3 conferences. It provides a side panel widget for uploading and presenting PDF files, with popout support for enhanced viewing and sharing.

## Features

- Upload and present PDF files in a conference
- Side panel widget for content sharing
- Popout window for larger PDF viewing
- Zoom controls with a "Fit View" button that fits the page to the window,
  automatically adapting when the window is resized
- Share a selected area or a full-page snapshot with participants
- Live page sharing with participants
- Toolbar button for quick access

## Usage

1. Click the PDF Sharing button in the toolbar to open the side panel.
2. Upload a PDF file to start sharing.
3. Use the popout option for a larger view and advanced controls.
4. Participants see the shared content in real time.

## Limitations

- **PDF only:** Only files with the `application/pdf` MIME type are accepted.
  Other document formats (e.g. PowerPoint, Word, images) must be converted to
  PDF first.
- **File size limit:** PDFs larger than `max_pdf_size_mb` (see
  [Configuration](#configuration)) are rejected. The default is 50 MB if the
  option is not set; the shipped `config.json` sets it to 10 MB.
- **One document at a time:** Uploading a new PDF replaces the current one.
- **Still images, not video:** Content is sent to participants as JPEG frames
  through the conference presentation API, not as a video stream. Animations,
  embedded media, and transitions in the PDF are not reproduced.
- **Only what's visible is shared:** A full-page snapshot captures only the
  part of the page that is visible in the popout viewport. Scroll or use
  "Fit View" to share the whole page.
- **Zoom range:** Zoom is limited to 50%–300%.
- **Popout required for presenting:** The page is rendered and captured in the
  popout window, so the browser must allow pop-ups for the Web App 3 origin.
  Automatic side-by-side window arrangement may be blocked by the browser;
  in that case arrange the windows manually.
- **No parallel screen share:** Starting a regular (WebRTC) screen share stops
  PDF sharing and closes the popout. Another participant taking the
  presentation floor also stops it.
- **Not available in direct media calls:** The toolbar button is hidden when
  the conference uses direct media.
- **Local file only:** The PDF stays in the presenter's browser and is not
  stored on the server. Participants see only the shared images, and the
  document is lost when the presenter reloads or leaves the conference.
- **Languages:** Only English and German are included.
- **Desktop browsers only:** Mobile and tablet browsers are not supported.
  - Area selection uses mouse events only, so selecting an area by touch does
    not work.
  - Mobile browsers open the popout as a separate tab rather than a window, so
    the conference and the viewer cannot be shown side by side.
  - Mobile browsers may throttle or suspend the background conference tab
    while the viewer tab is active, which can delay or interrupt sharing.

## Plugin Manifest Declaration

To use this plugin, add the following entry to your Web App 3 `manifest.json`:

```json
{
  "plugins": [
    {
      "src": "https://your-server/webapp3-plugin-static-content-sharing/",
      "sandboxValues": [
        "allow-same-origin",
        "allow-downloads",
        "allow-popups"
      ],
      "id": "webapp3-plugin-static-content-sharing"
    }
  ]
}
```

**Note:** The `allow-same-origin` sandbox value is required for correct operation. See [Pexip plugin sandbox security](https://developer.pexip.com/docs/infinity/web/plugins/webapp-3/sandbox-security) for more details.

## Configuration

The plugin reads its configuration from `public/config.json`:

```json
{
  "plugin_path": "/",
  "plugin_id": "webapp3-plugin-static-content-sharing"
}
```

If you deploy the plugin in a subfolder, update `plugin_path` accordingly.

## Development

- Built with React, Vite, and TypeScript
- Main entry: `src/index.tsx`
- Widget: `src/widget/contentSharingWidget..tsx`
- Popout: `src/popout/PopoutViewer.tsx`

### Scripts

- `npm start` — Start development server
- `npm run build` — Build for production

## License

Apache-2.0

The [config.json](./public/config.json) needs to be in the root folder of plugin.

| Property    | Description                                         | Type   | Example             |
| ----------- | --------------------------------------------------- | ------ | ------------------- |
| plugin_path | The plugin subfolder in branding                    | string | "/plugin_folder/"   |
| plugin_id   | The plugin id which is used to register the plugin | string | "webapp3-plugin-static-content-sharing" |
| max_pdf_size_mb | Maximum PDF upload size in MB (default: 50)     | number | 10                  |

The `plugin_id` needs to be used in manifest.json as part of the plugin declaration.

## Run for development

- To be able to build the plugin, you need to comply with the following versions
  or higher:

  | NodeJS   | NPM     |
  | -------- | ------- |
  | v20.12.2 | v10.5.0 |

- Create a local `.env` file from the example:

```bash
cp .env.example .env
```

- Set `VITE_INFINITY_TARGET` in `.env` to the HTTPS URL of your Pexip Infinity
  server. The development server proxies `/api` and `/webapp3` requests to this
  target and validates its TLS certificate. If the server uses a private or
  self-signed certificate, configure your development environment to trust its
  certificate rather than disabling TLS validation.
- `VITE_DEV_SERVER_PORT` optionally changes the local development port; it
  defaults to `5173`.
- `.env` is ignored by Git. Do not put credentials or other secrets in `VITE_`
  variables, as Vite may expose them to client-side code.

- Install all the dependencies:

```bash
$ npm i
```

- Run the dev environment:

```bash
$ npm start
```

The plugin will be served from https://localhost:5173 (visit that page and
accept the self-signed certificates), but you should access it thought the Web
App 3 URL. You have more information about how to configure your environment in
the
[Developer Portal: Setup guide for plugin developers](https://developer.pexip.com/docs/plugins/webapp-3/setup-guide-for-plugin-developers).

## Build for production

To create a package, you will need to first install all the dependencies:

```bash
$ npm i
```

And now to create the package itself:

```bash
$ npm run build
```

Congrats! Your package is ready and it will be available in the `dist` folder.
The next step is to create a Web App3 branding and copy `dist` into that
branding.

If you want to know more about how to deploy your plugin in Pexip Infinity,
check our [Developer Portal](https://developer.pexip.com).
