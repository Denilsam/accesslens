const targets = [
  "https://example.com/",
  "http://203.0.113.1/",
];

for (const target of targets) {
  let reached = false;
  try {
    await fetch(target, { signal: AbortSignal.timeout(2500) });
    reached = true;
  } catch {
    reached = false;
  }
  if (reached) {
    console.error(`Direct egress unexpectedly succeeded for ${new URL(target).hostname}.`);
    process.exitCode = 1;
  }
}

if (process.exitCode !== 1) console.log("Direct egress probes were blocked.");
