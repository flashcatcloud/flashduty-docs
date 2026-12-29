// Flashcat RUM for the hosted docs site: page loads, JS errors (including the
// search box's own) and request failures. Mintlify runs every .js file in the
// docs root on every page. Other hosts (the offline docs image, local previews,
// Mintlify preview deployments) never load it.
(() => {
  if (location.hostname !== 'docs.flashduty.com' || window.FC_RUM) return;
  const SDK = 'https://static.flashduty.com/browser-sdk/v0.8.3/flashcat-rum.js';
  const SDK_SRI = 'sha384-Jwoh325puMTcYYlGpE+eigRrSOIMPXjE52MfClfncBh1Q41/TC6HsfIB8wlQfjnE';
  const rum = (window.FC_RUM = { q: [], onReady(c) { this.q.push(c); } });
  const script = document.createElement('script');
  script.async = true;
  script.src = SDK;
  script.integrity = SDK_SRI;
  script.crossOrigin = 'anonymous';
  document.head.appendChild(script);
  rum.onReady(() => {
    window.FC_RUM.init({
      applicationId: 'wWr9cTjdrJvpBv53z3wYAB',
      clientToken: '3daabce3e5f65eb1b106551fc8c4fda2973',
      service: 'flashduty-docs',
      env: 'production',
      version: '1.0.0',
      sessionSampleRate: 100,
      sessionReplaySampleRate: 10,
      defaultPrivacyLevel: 'mask-user-input',
      // Errors thrown by browser extensions are not the site's.
      beforeSend(event) {
        if (event.type !== 'error') return true;
        const error = event.error || {};
        if (/metamask|ethereum/i.test(error.message || '')) return false;
        const causes = Array.isArray(error.causes) ? error.causes : [];
        const frames = JSON.stringify([error.stack].concat(causes.map((c) => c && c.stack))) || '';
        return !/(?:chrome|moz|safari|ms-browser|opera)-extension:\/\//i.test(frames);
      },
    });
  });
})();
