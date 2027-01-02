// The worker as the browser runs it: a pushed message is shown with the page
// it names, and a click opens that page and nothing but a web page.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const source = readFileSync(
  resolve(import.meta.dirname, "../public/push-worker.js"),
  "utf8",
);

const showNotification = vi.fn();
const openWindow = vi.fn();
const handlers: Record<string, (event: unknown) => void> = {};

beforeEach(() => {
  vi.clearAllMocks();
  const self = {
    addEventListener: (name: string, fn: (event: unknown) => void) =>
      (handlers[name] = fn),
    registration: {
      scope: "https://sid.example.com/account/",
      showNotification,
    },
    clients: { openWindow },
    location: new URL("https://sid.example.com/account/push-worker.js"),
  };
  new Function("self", source)(self);
});

function click(url?: string) {
  const close = vi.fn();
  handlers.notificationclick({
    notification: { close, data: { url } },
    waitUntil: vi.fn(),
  });
  expect(close).toHaveBeenCalledTimes(1);
}

describe("the account pages' push worker", () => {
  it("shows a message, one notification per page it opens", () => {
    const url = "https://recipes.example.com/register?invitation=a";
    handlers.push({
      data: { json: () => ({ title: "Invitation", body: "Bob", url }) },
      waitUntil: vi.fn(),
    });
    expect(showNotification).toHaveBeenCalledWith("Invitation", {
      body: "Bob",
      tag: url,
      data: { url },
    });
  });

  // An invitation opens at the inviting site, which may be another origin.
  it("opens the page the notification names", () => {
    click("https://recipes.example.com/register?invitation=a");
    expect(openWindow).toHaveBeenCalledWith(
      "https://recipes.example.com/register?invitation=a",
    );
  });

  it("opens the account when a notification names no page", () => {
    click();
    expect(openWindow).toHaveBeenCalledWith("https://sid.example.com/account/");
  });

  it("opens nothing but a web page", () => {
    click("javascript:alert(1)");
    click("http://recipes.example.com/");
    expect(openWindow).not.toHaveBeenCalled();
  });
});
