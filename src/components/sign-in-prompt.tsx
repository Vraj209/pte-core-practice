"use client";

import { useState } from "react";
import { ArrowRight } from "@phosphor-icons/react";
import { notifyAccountChange, useAccountSync } from "@/lib/auth-client";
import { AccountDialog, type Entry } from "./account";
import { Wordmark } from "./common";

export function SignInPrompt({ error }: { error?: string }) {
  const [entry, setEntry] = useState<Entry | null>(null);
  useAccountSync();
  return (
    <main className="sign-in-page">
      <section className="sign-in-panel" aria-labelledby="welcome-title">
        <div className="sign-in-art">
          <span className="brand">
            <Wordmark />
          </span>
        </div>
        <div className="sign-in-copy">
          <h1 id="welcome-title">Ready to practise?</h1>
          <p>{error ?? "Sign in or create an account to continue."}</p>
          <div className="sign-in-actions">
            {error ? (
              <button className="primary" onClick={() => location.reload()}>
                Try again
              </button>
            ) : (
              <>
                <button className="primary" onClick={() => setEntry("signIn")}>
                  Sign in <ArrowRight aria-hidden />
                </button>
                <button className="secondary" onClick={() => setEntry("signUp")}>
                  Create account
                </button>
              </>
            )}
          </div>
        </div>
      </section>
      {entry && (
        <AccountDialog
          initialView={entry}
          user={null}
          busy={false}
          close={() => setEntry(null)}
          onChange={notifyAccountChange}
        />
      )}
    </main>
  );
}
