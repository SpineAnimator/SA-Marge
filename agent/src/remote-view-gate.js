export function assertRemoteViewReady(status) {
  const verified = status
    && status.required === true
    && status.connected === true
    && status.verified === true
    && typeof status.identityProof === "string"
    && status.identityProof.trim().length > 0;
  if (!verified) {
    const error = new Error("Pairing is disabled until Symbiotyc RemoteView is connected and its identity proof is verified.");
    error.code = "REMOTEVIEW_REQUIRED";
    error.status = 503;
    throw error;
  }
  return true;
}
