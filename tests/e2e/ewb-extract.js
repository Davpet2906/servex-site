const POPUP_WIDTH = 500;
const POPUP_HEIGHT = 650;
function normalizePopupFeaturesString(options) {
    let windowFeatures = {};
    // This should be avoided because it adds extra time to the popup command.
    if (typeof options === 'string') {
        // Convert string of `key=value,foo=bar` into an object
        const windowFeaturePairs = options.split(',');
        for (const pair of windowFeaturePairs){
            const [key, value] = pair.trim().split('=');
            if (key && value) {
                windowFeatures[key] = value;
            }
        }
    } else if (options) {
        windowFeatures = options;
    }
    return windowFeatures;
}
// Apply default values to the input feature set
function getPopupFeaturesString(options) {
    const windowFeatures = normalizePopupFeaturesString(options);
    const width = windowFeatures.width ?? POPUP_WIDTH;
    const height = windowFeatures.height ?? POPUP_HEIGHT;
    const top = windowFeatures.top ?? Math.max(0, (window.screen.height - height) * 0.5);
    const left = windowFeatures.left ?? Math.max(0, (window.screen.width - width) * 0.5);
    // Create a reasonable popup
    // https://developer.mozilla.org/en-US/docs/Web/API/Window/open#Window_features
    return featureObjectToString({
        ...windowFeatures,
        // Toolbar buttons (Back, Forward, Reload, Stop buttons).
        toolbar: windowFeatures.toolbar ?? 'no',
        menubar: windowFeatures.menubar ?? 'no',
        // Shows the location bar or the address bar.
        location: windowFeatures.location ?? 'yes',
        resizable: windowFeatures.resizable ?? 'yes',
        // If this feature is on, then the new secondary window has a status bar.
        status: windowFeatures.status ?? 'no',
        scrollbars: windowFeatures.scrollbars ?? 'yes',
        top,
        left,
        width,
        height
    });
}
function featureObjectToString(features) {
    return Object.keys(features).reduce((prev, current)=>{
        let value = features[current];
        if (typeof value === 'boolean') {
            value = value ? 'yes' : 'no';
        }
        if (current && value) {
            if (prev) prev += ',';
            return `${prev}${current}=${value}`;
        }
        return prev;
    }, '');
}

async function openBrowserAsync(url, browserParams = {}) {
  const { windowName = '_blank', windowFeatures } = browserParams;
  const features = getPopupFeaturesString(windowFeatures);
  window.open(url, windowName, features);
  return { type: 'opened' };
}
