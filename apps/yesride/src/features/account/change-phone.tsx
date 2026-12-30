import {Button as RideButton,Form as RideForm,Input as RideInput} from "@heroui/react";
import { Panel, Code, Art } from "../../shared/elements";
import { useState } from "react";
import { api } from "../../shared/api";

export function ChangePhone({
  activeShift,
  current,
  token,
  signedOut,
}: {
  activeShift: boolean;
  current: string;
  token: string;
  signedOut: () => void;
}) {
  const [next, set] = useState(""),
    [challenge, ask] = useState(""),
    [oldProof, save] = useState("");
  const [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [dialog, open] = useState(false),
    [stage, step] = useState<"info" | "verify" | "done">("info");
  const [digits, type] = useState("");
  const target = oldProof ? next : current;
  async function verify(otp: string) {
    if (busy) return;
    fail("");
    wait(true);
    try {
      if (!challenge) {
        const data = await api<{ challengeId: string }>("auth/otp", {
          phone: target,
        });
        type("");
        ask(data.challengeId);
        return;
      }
      const result = await api<{ verificationToken: string }>(
        "auth/otp/confirm",
        { phone: target, challengeId: challenge, otp },
      );
      if (!oldProof) {
        type("");
        save(result.verificationToken);
        ask("");
        return;
      }
      await api(
        "account/change-phone",
        {
          previous: current,
          next,
          oldProof,
          newProof: result.verificationToken,
        },
        token,
      );
      step("done");
    } catch (e) {
      if (e instanceof Error && e.message === "409") {
        save("");
        ask("");
        fail(
          "Finish your shift and use a number that is not already registered.",
        );
      } else
        fail("Unable to verify. Check the code or restart after a minute.");
    } finally {
      wait(false);
    }
  }
  function close() {
    if (busy) return;
    if (stage === "done") return signedOut();
    open(false);
    step("info");
    set("");
    ask("");
    save("");
    fail("");
  }
  return (
    <>
      <RideButton variant="ghost" className="info-row" onPress={() => open(true)}>
        <span>
          <small>Verified mobile</small>
          {current}
        </span>
        <small>Change ›</small>
      </RideButton>
      {dialog && (
        <Panel
          full={stage === "verify"}
          title={
            stage === "done" ? "Mobile number changed" : "Change mobile number"
          }
          art={
            stage === "info" ? "phone" : stage === "done" ? "done" : undefined
          }
          close={close}
        >
          {stage === "info" && activeShift ? (
            <>
              <p>
                Finish your active shift before changing your mobile number.
              </p>
              <RideButton variant="ghost" className="ink" onPress={close}>
                Got it
              </RideButton>
            </>
          ) : stage === "info" ? (
            <>
              <p>
                End your shift first. Verify both numbers within five minutes.
                This clears your courier password, changes your Yespiz account
                and signs out all devices.
              </p>
              <div className="actions">
                <RideButton variant="ghost" className="text" onPress={close}>
                  Cancel
                </RideButton>
                <RideButton variant="ghost" className="ink" onPress={() => step("verify")}>
                  Continue
                </RideButton>
              </div>
            </>
          ) : stage === "done" ? (
            <RideButton variant="ghost" className="ink" onPress={close}>
              Sign in again
            </RideButton>
          ) : (
            <RideForm
              className="phone-flow"
              key={challenge || target}
              onSubmit={(e) => {
                e.preventDefault();
                void verify(
                  String(new FormData(e.currentTarget).get("otp") ?? ""),
                );
              }}
            >
              {oldProof && !challenge && (
                <>
                  <Art name="done" />
                  <h3>Current number verified</h3>
                  <p>Verify {next} to finish this change.</p>
                </>
              )}
              {!oldProof && !challenge && (
                <label>
                  New mobile number
                  <RideInput
                    type="tel"
                    placeholder="+43 664 1234567"
                    required
                    pattern="[+][1-9][0-9]{6,14}"
                    value={next}
                    onChange={(e) =>
                      set(e.target.value.replace(/[\s()-]/g, ""))
                    }
                  />
                </label>
              )}
              {challenge && (
                <Code
                  label={"Code sent to " + target}
                  name="otp"
                  invalid={!!error}
                  change={(v) => {
                    type(v);
                    fail("");
                  }}
                />
              )}
              {error && <p role="alert">{error}</p>}
              <RideButton type="submit" variant="ghost"
                className="primary"
                isDisabled={
                  busy ||
                  (!!challenge && (digits.length !== 6 || !!error)) ||
                  current === next ||
                  !/^\+[1-9]\d{6,14}$/.test(next)
                }
              >
                {!challenge
                  ? "Send code to " + target
                  : oldProof
                    ? "Change number and sign out"
                    : "Verify current number"}
              </RideButton>
              <RideButton variant="ghost"
                type="button"
                className="text"
                isDisabled={busy}
                onPress={close}
              >
                Cancel
              </RideButton>
            </RideForm>
          )}
        </Panel>
      )}
    </>
  );
}
