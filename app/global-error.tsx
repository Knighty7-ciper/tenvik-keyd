"use client";

/**
 * The last boundary, around the root layout itself.
 *
 * app/error.tsx sits inside the root layout, so it cannot catch a failure
 * in the layout. This one can, and it has to draw its own html and body
 * because the layout did not render.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  if (error.digest?.startsWith("NEXT_REDIRECT")) throw error;

  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#09090b", color: "#e4e4e7" }}>
        <main
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "2rem",
            fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
          }}
        >
          <div style={{ maxWidth: "32rem" }}>
            <p
              style={{
                fontSize: "10px",
                letterSpacing: ".16em",
                textTransform: "uppercase",
                color: "#71717a",
              }}
            >
              Tenvik
            </p>
            <h1 style={{ marginTop: ".75rem", fontSize: "24px", lineHeight: 1.2 }}>
              The application could not start this page.
            </h1>
            <p style={{ marginTop: ".75rem", color: "#a1a1aa", lineHeight: 1.6 }}>
              Nothing you entered was saved. Try again, and if it keeps
              happening, send us the reference below.
            </p>
            {error.digest ? (
              <p style={{ marginTop: "1rem", fontFamily: "monospace", fontSize: "12px", color: "#a1a1aa" }}>
                Reference: {error.digest}
              </p>
            ) : null}
            <button
              type="button"
              onClick={reset}
              style={{
                marginTop: "1.5rem",
                padding: ".5rem 1rem",
                borderRadius: ".5rem",
                border: "none",
                background: "#10b981",
                color: "#09090b",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
