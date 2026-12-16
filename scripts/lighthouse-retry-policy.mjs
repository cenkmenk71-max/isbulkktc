export function shouldRetryLighthouseFailure(exitCode, output, signal = null) {
  return (
    exitCode !== 0 &&
    !signal &&
    /\\bNO_NAVSTART\\b/.test(String(output))
  );
}
