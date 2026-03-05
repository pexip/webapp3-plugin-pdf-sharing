# Installation Notes for PDF Viewer Widget

The widget has been updated to support PDF upload and viewing using react-pdf.

## Installation

Due to peer dependency conflicts with @pexip/components (requires React 19) and the current React version (18.3.1), you need to install dependencies with the `--legacy-peer-deps` flag:

```bash
npm install --legacy-peer-deps
```

## Features

The updated widget now provides:

- **PDF Upload**: Upload PDF files using a file input
- **Page Navigation**: Navigate through PDF pages with Previous/Next buttons
- **Zoom Controls**: Zoom in/out with buttons (50% to 300%)
- **Page Counter**: Display current page and total pages
- **Toast Notifications**: Success message when PDF is loaded

## Usage

1. Click the file input to select a PDF file
2. Use the navigation buttons to move between pages
3. Use zoom buttons to adjust the viewing scale
4. The PDF will be displayed with proper styling and borders

## Technical Details

- Uses `react-pdf` for PDF rendering
- PDF.js worker loaded from unpkg CDN
- PDF files are read as data URLs using FileReader API
- State management handled in the model component
- View component provides the UI controls
