// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refreshMock = vi.hoisted(() => vi.fn());
const acceptAccountLegalUpdateMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));
vi.mock("@clerk/nextjs", () => ({
  SignOutButton: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/app/legal-update-actions", () => ({
  acceptAccountLegalUpdate: acceptAccountLegalUpdateMock,
}));

import AccountLegalUpdateShell, {
  type AccountLegalUpdateCopy,
} from "@/components/legal/AccountLegalUpdateShell";

const copy: AccountLegalUpdateCopy = {
  eyebrow: "Legal update",
  title: "Review the updated Terms and Privacy Policy",
  description:
    "Review Terms v{termsVersion} and Privacy v{privacyVersion} to continue.",
  termsLinkLabel: "Terms of Service",
  privacyLinkLabel: "Privacy Policy",
  termsAgreement: "I accept the Terms of Service v{termsVersion}.",
  privacyAcknowledgement:
    "I acknowledge that I reviewed the Privacy Policy v{privacyVersion}.",
  continueAction: "Continue",
  savingAction: "Saving…",
  signOutAction: "Sign out",
  retryAction: "Try again",
  unavailableTitle: "The legal update is temporarily unavailable",
  unavailableDescription: "Try again, or sign out and return later.",
  authRequiredError: "Your session could not be verified.",
  acceptanceRequiredError: "Complete both confirmations.",
  unavailableError: "Your acknowledgement could not be saved.",
  acceptedMessage: "Legal update saved.",
};

const requiredState = {
  status: "required" as const,
  terms: {
    id: "11111111-1111-4111-8111-111111111111",
    version: "1.1",
    url: "https://retired-preview.example/terms-v1.1.pdf",
    downloadUrl: "/documents-rules-ppa/ironclad-terms-of-service-v1.1.pdf",
  },
  privacy: {
    id: "22222222-2222-4222-8222-222222222222",
    version: "1.1",
    url: "https://retired-preview.example/privacy-v1.1.pdf",
    downloadUrl: "/documents-rules-ppa/ironclad-privacy-policy-v1.1.pdf",
  },
};
const currentTermsAgreement = "I accept the Terms of Service v1.1.";
const currentPrivacyAcknowledgement =
  "I acknowledge that I reviewed the Privacy Policy v1.1.";

describe("AccountLegalUpdateShell", () => {
  beforeEach(() => {
    refreshMock.mockReset();
    acceptAccountLegalUpdateMock.mockReset();
    acceptAccountLegalUpdateMock.mockResolvedValue({
      status: "success",
      code: "accepted",
    });
  });
  afterEach(() => cleanup());

  it("shows two unchecked required controls and immutable successor links", () => {
    render(<AccountLegalUpdateShell state={requiredState} copy={copy} />);

    expect(
      screen.getByRole("heading", { name: copy.title })
    ).toHaveFocus();
    const terms = screen.getByRole("checkbox", {
      name: currentTermsAgreement,
    });
    const privacy = screen.getByRole("checkbox", {
      name: currentPrivacyAcknowledgement,
    });
    expect(terms).not.toBeChecked();
    expect(privacy).not.toBeChecked();
    expect(terms).toBeRequired();
    expect(privacy).toBeRequired();
    expect(terms).toBeInvalid();
    expect(privacy).toBeInvalid();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(acceptAccountLegalUpdateMock).not.toHaveBeenCalled();

    expect(
      screen.getByRole("link", { name: /Terms of Service v1\.1/ })
    ).toHaveAttribute("href", requiredState.terms.downloadUrl);
    expect(
      screen.getByRole("link", { name: /Privacy Policy v1\.1/ })
    ).toHaveAttribute("href", requiredState.privacy.downloadUrl);
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
    expect(screen.queryByText(/allow analytics/i)).not.toBeInTheDocument();
  });

  it("renders the exact Effective versions for the v1.1/v1.2 transition", () => {
    render(
      <AccountLegalUpdateShell
        state={{
          ...requiredState,
          privacy: {
            ...requiredState.privacy,
            version: "1.2",
            url: "/documents-rules-ppa/ironclad-privacy-policy-v1.2.pdf",
            downloadUrl: "/documents-rules-ppa/ironclad-privacy-policy-v1.2.pdf",
          },
        }}
        copy={copy}
      />
    );

    expect(screen.getByText("Review Terms v1.1 and Privacy v1.2 to continue."))
      .toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: currentTermsAgreement })
    ).toBeRequired();
    expect(
      screen.getByRole("checkbox", {
        name: "I acknowledge that I reviewed the Privacy Policy v1.2.",
      })
    ).toBeRequired();
    expect(
      screen.getByRole("link", { name: /Privacy Policy v1\.2/ })
    ).toHaveAttribute(
      "href",
      "/documents-rules-ppa/ironclad-privacy-policy-v1.2.pdf"
    );
  });

  it("shows only the unchecked Privacy acknowledgement and sends no Terms assertion in carry-forward mode", () => {
    const privacy = { ...requiredState.privacy, version: "1.4", downloadUrl: "/documents-rules-ppa/ironclad-privacy-policy-december-seven-v1.4.pdf" };
    render(<AccountLegalUpdateShell state={{ ...requiredState, privacy, termsPreviouslyAccepted: true }} copy={copy} casterSubmission />);

    expect(screen.getByRole("heading", { name: copy.privacyLinkLabel })).toHaveFocus();
    expect(screen.queryByText(/Review Terms/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Terms of Service/ })).not.toBeInTheDocument();
    const confirmation = screen.getByRole("checkbox", { name: "I acknowledge that I reviewed the Privacy Policy v1.4." });
    expect(confirmation).not.toBeChecked();
    expect(confirmation).toBeRequired();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Privacy Policy v1\.4/ })).toHaveAttribute("href", privacy.downloadUrl);

    const form = confirmation.closest("form")!;
    expect(form).toHaveAttribute("action", "/api/caster/legal-acceptance");
    fireEvent.click(confirmation);
    const fields = new FormData(form);
    expect(fields.get("termsDocumentId")).toBe(requiredState.terms.id);
    expect(fields.has("termsAccepted")).toBe(false);
    expect(fields.get("privacyAcknowledged")).toBe("acknowledged");
  });

  it("keeps an unchecked submission browser-invalid without invoking the action", () => {
    render(<AccountLegalUpdateShell state={requiredState} copy={copy} />);

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(
      screen.getByRole("checkbox", { name: currentTermsAgreement })
    ).toBeInvalid();
    expect(
      screen.getByRole("checkbox", { name: currentPrivacyAcknowledgement })
    ).toBeInvalid();
    expect(acceptAccountLegalUpdateMock).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("provides safe retry and sign-out escapes when lookup fails closed", () => {
    render(
      <AccountLegalUpdateShell state={{ status: "unavailable" }} copy={copy} />
    );

    expect(
      screen.getByRole("heading", { name: copy.unavailableTitle })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("refreshes normal content only after a successful server acceptance", async () => {
    render(<AccountLegalUpdateShell state={requiredState} copy={copy} />);

    fireEvent.click(
      screen.getByRole("checkbox", { name: currentTermsAgreement })
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: currentPrivacyAcknowledgement })
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      copy.acceptedMessage
    );
    await waitFor(() => expect(refreshMock).toHaveBeenCalledOnce());
    expect(acceptAccountLegalUpdateMock).toHaveBeenCalledOnce();
  });

  it("does not refresh normal content after a rejected server acceptance", async () => {
    acceptAccountLegalUpdateMock.mockResolvedValue({
      status: "error",
      code: "unavailable",
    });
    render(<AccountLegalUpdateShell state={requiredState} copy={copy} />);

    fireEvent.click(
      screen.getByRole("checkbox", { name: currentTermsAgreement })
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: currentPrivacyAcknowledgement })
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      copy.unavailableError
    );
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("uses a full-page responsive shell without fixed overlay content", () => {
    const { container } = render(
      <AccountLegalUpdateShell state={requiredState} copy={copy} />
    );

    const main = screen.getByRole("main");
    expect(main).toHaveClass("min-h-screen", "overflow-x-hidden", "px-4");
    expect(container.querySelector(".fixed")).not.toBeInTheDocument();
    expect(container.querySelector("[class~='sm:grid-cols-2']"))
      .toBeInTheDocument();
  });
});
