// The account pages' service worker: it shows what the installation sends to
// this browser and opens the page a notification names. The installation
// encrypts each message to this browser, so its address is the
// installation's own statement; an invitation may open at another site.

self.addEventListener("push", (event) => {
  const { title, body, url } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      // The same invitation sent again replaces the one shown.
      tag: url,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { url } = event.notification.data;
  const target = new URL(url || self.registration.scope);
  if (!["https:", self.location.protocol].includes(target.protocol)) return;
  event.waitUntil(self.clients.openWindow(target.href));
});
