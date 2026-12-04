# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-04

### Added

- Upload and present PDF files in a Pexip Web App 3 conference.
- Side panel widget for content sharing.
- Popout window for larger PDF viewing.
- Zoom controls with a "Fit View" button.
- Share a selected area or a full-page snapshot with participants.
- Live page sharing with participants.
- Toolbar button for quick access.
- English and German localization.

### Changed

- **Breaking:** Renamed the plugin from `webapp3-plugin-static-content-sharing`
  to `webapp3-plugin-pdf-sharing`. The `plugin_id` in `config.json` changed, so
  existing Web App 3 `manifest.json` entries must be updated to the new `id`
  (and `src` path, if the deployment folder is renamed).
- Updated i18next, react-pdf, and sass-embedded dependencies.
- "Fit View" button now recomputes the fit scale from the current window size
  and refreshes when the window is resized, so the page always fits the current
  viewport.
- German translation of the fit label changed to "Ansicht anpassen"; English
  label changed to "Fit View".

### Fixed

- Resolve plugin URLs without query or fragment interference and restrict popout
  navigation to HTTP(S) URLs on the widget's origin.
- Open the sibling popout page using a fixed relative URL instead of passing
  document-location-derived data to window navigation.

### Security

- Reduced the plugin `sandboxValues` to `allow-same-origin` and `allow-popups`,
  removing the unused `allow-downloads` and `allow-popups-to-escape-sandbox`.

[1.0.0]: https://github.com/pexip/webapp3-plugin-static-content-sharing/releases/tag/v1.0.0
