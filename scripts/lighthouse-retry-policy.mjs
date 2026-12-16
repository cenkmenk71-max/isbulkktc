export function shouldRetryLighthouseFailure(exitCode, output, signal = null) {
  return (
    exitCode !== 0 &&
    !signal &&
    String(output).includes("NO_NAVSTART")
  );
}
