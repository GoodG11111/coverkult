const { app, BrowserWindow, Menu } = require('electron')
const path = require('path')
app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  const w = new BrowserWindow({ width: 1200, height: 800, minWidth: 380, backgroundColor: '#0E0E10', title: 'COVERKULT' })
  w.loadFile(path.join(__dirname, '../dist/index.html'))
})
app.on('window-all-closed', () => app.quit())
