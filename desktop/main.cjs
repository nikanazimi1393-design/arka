const { app, BrowserWindow, shell } = require("electron");

const ARKA_URL = "https://arka.nova-f111cb7d.workers.dev/";
const ARKA_ORIGIN = new URL(ARKA_URL).origin;

function createWindow() {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 760,
    minHeight: 560,
    title: "آرکا",
    backgroundColor: "#0e1621",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  window.once("ready-to-show", () => window.show());

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  window.webContents.on("will-navigate", (event, url) => {
    try {
      if (new URL(url).origin !== ARKA_ORIGIN) {
        event.preventDefault();
        if (isSafeExternalUrl(url)) shell.openExternal(url);
      }
    } catch {
      event.preventDefault();
    }
  });

  window.loadURL(ARKA_URL);
}

function isSafeExternalUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
