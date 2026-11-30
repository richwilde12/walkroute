/* Walk Route — settings. Edit this file, then upload it with the rest of the web folder. */
window.WALK_CONFIG = {
  // Build marker shown in the Guide tab.
  build: '2026-11-30 · v2.1',

  // Your Apps Script web app address (Deploy → Manage deployments → Web app URL, ends in /exec).
  // Leave empty to run without shared walks (GPX import from the phone still works).
  appsScriptUrl: '',

  // The group code that the Apps Script `setup` function printed. Required for shared walks.
  groupCode: '',

  // Free Ordnance Survey map (OS OpenData: shows public footpaths, free with no usage charges).
  // Get a key at https://osdatahub.os.uk: sign up on the free OpenData plan, create a project, add "OS Maps API".
  osKey: 'p3a57GzYDaqcyNeKFtW94Q8nqcQRYuDp',

  // How much map to save around the route. Zoom 16 is the closest free OpenData zoom; the app stretches it beyond that.
  offline: { bufferMetres: 500, minZoom: 12, maxZoom: 16 },

  // Default warning distance, metres (each walk can change it in Set up).
  defaultThreshold: 30
};
