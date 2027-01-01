import { describe, expect, it, vi } from "vitest";

// A Quasar dialog as its plugin returns it: the page's OK or cancel handler
// is called on the user's answer.
function dialogAnswering(answer: { ok: unknown } | "cancel") {
  return vi.fn(() => {
    const chain = {
      onOk(fn: (value?: unknown) => void) {
        if (answer !== "cancel") queueMicrotask(() => fn(answer.ok));
        return chain;
      },
      onCancel(fn: () => void) {
        if (answer === "cancel") queueMicrotask(fn);
        return chain;
      },
    };
    return chain;
  });
}

describe("the account application's configuration", () => {
  // What is tested: a page run before the application configured it fails
  // with the reason. Bug prevented: a ceremony started on no password client,
  // or a confirmation silently skipped.
  it("refuses to run unconfigured", async () => {
    vi.resetModules();
    const { useAccountAuth, useAccountDialogs } = await import("./config");
    expect(() => useAccountAuth()).toThrow(/configureAccount/);
    expect(() => useAccountDialogs()).toThrow(/configureAccount/);
  });

  it("runs the pages on the dialogs it was given", async () => {
    vi.resetModules();
    const { configureAccount, useAccountDialogs } = await import("./config");
    const dialogs = {
      notify: vi.fn(),
      confirm: vi.fn(),
      prompt: vi.fn(),
    };
    configureAccount({ passwordClient: vi.fn(), dialogs });
    expect(useAccountDialogs()).toBe(dialogs);
  });

  // The waiting request names its own application, which need not be the one
  // serving these pages. Bug prevented: both sent, and a reset refused
  // because they name different applications.
  it("aims a mailed link at the request, or at the serving application", async () => {
    vi.resetModules();
    const { configureAccount, mailedLinkTarget } = await import("./config");
    configureAccount({
      passwordClient: vi.fn(),
      dialogs: { notify: vi.fn(), confirm: vi.fn(), prompt: vi.fn() },
      clientId: "notes",
    });
    const rd = "https://sid.example.com/oauth2/authorize?client_id=other";
    expect(mailedLinkTarget(rd)).toEqual({ continuation: rd });
    expect(mailedLinkTarget(undefined)).toEqual({ clientId: "notes" });
  });
});

describe("the account dialogs over Quasar's plugins", () => {
  // What is tested: each dialog maps to the Quasar call and resolves with
  // the user's answer. Bug prevented: an irreversible operation run on a
  // cancelled confirmation, or a rename applied when the user cancelled.
  it("notes an outcome by its kind", async () => {
    const { quasarAccountDialogs } = await import("./config");
    const notify = vi.fn();
    quasarAccountDialogs({ notify, dialog: vi.fn() }).notify(
      "positive",
      "Profile saved",
    );
    expect(notify).toHaveBeenCalledWith({
      type: "positive",
      message: "Profile saved",
    });
  });

  it("confirms only on OK, and cannot be dismissed by a click outside", async () => {
    const { quasarAccountDialogs } = await import("./config");
    const ok = dialogAnswering({ ok: undefined });
    const request = { title: "Remove", message: "It cannot be undone." };
    await expect(
      quasarAccountDialogs({ notify: vi.fn(), dialog: ok }).confirm(request),
    ).resolves.toBe(true);
    expect(ok).toHaveBeenCalledWith({
      ...request,
      cancel: true,
      persistent: true,
    });

    const cancelled = dialogAnswering("cancel");
    await expect(
      quasarAccountDialogs({ notify: vi.fn(), dialog: cancelled }).confirm(
        request,
      ),
    ).resolves.toBe(false);
  });

  it("returns the entered value, or nothing when cancelled", async () => {
    const { quasarAccountDialogs } = await import("./config");
    const entered = dialogAnswering({ ok: "Work laptop" });
    await expect(
      quasarAccountDialogs({ notify: vi.fn(), dialog: entered }).prompt({
        title: "Rename",
        value: "Laptop",
      }),
    ).resolves.toBe("Work laptop");
    expect(entered).toHaveBeenCalledWith({
      title: "Rename",
      prompt: { model: "Laptop", type: "text" },
      cancel: true,
    });

    const cancelled = dialogAnswering("cancel");
    await expect(
      quasarAccountDialogs({ notify: vi.fn(), dialog: cancelled }).prompt({
        title: "Rename",
        value: "Laptop",
      }),
    ).resolves.toBeNull();
  });
});
