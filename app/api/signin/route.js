import { cookies } from "next/headers";
import { signInOrCreate, signOut, getPastor } from "../../../lib/auth.mjs";

export async function POST(request) {
  // Nov 3, 2026, agent-test fix W12: every failure used to
  // return 401, including malformed JSON and validation
  // errors. A malformed request is not an authentication
  // failure: 400 for malformed or invalid input, 401 only
  // for a wrong password.
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "That sign-in request was not valid." }, { status: 400 });
  }
  try {
    const session = await signInOrCreate(body);
    const store = await cookies();
    // Dec 4, 2026, Phase B #17: the session cookie is
    // Secure only over https. Localhost sign-in is plain
    // http, and a Secure cookie would never be sent back
    // there, so the flag follows the request's own protocol.
    const secure = new URL(request.url).protocol === "https:";
    store.set("flockpath_session", session.token, {
      httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 7 * 24 * 60 * 60,
    });
    const pastor = getPastor(session.email);
    return Response.json({ ok: true, email: session.email, name: session.name, church: session.church, role: pastor?.role ?? "pastor", denomination: pastor?.denomination ?? "non-denominational" });
  } catch (e) {
    const validation = ["Enter a valid email.", "Password must be at least 8 characters.", "Name and church are required.", "Your first name is required."];
    // Nov 4, 2026, lockout: a locked account is not a wrong
    // password, it is a rate limit. 429 says so plainly.
    // Dec 4, 2026, Phase B #9: the lockout no longer names
    // itself in the message (wrong password and locked-out
    // share one generic message), so the status now rides on
    // the error's status property, not on matching its text.
    const status = validation.includes(e.message) ? 400 : e.status ?? 401;
    return Response.json({ ok: false, error: e.message }, { status });
  }
}

export async function DELETE(request) {
  const store = await cookies();
  signOut(store.get("flockpath_session")?.value);
  // Same conditional Secure as the sign-in set above, so
  // the clear actually clears a Secure cookie over https.
  const secure = new URL(request.url).protocol === "https:";
  store.set("flockpath_session", "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
  return Response.json({ ok: true });
}
