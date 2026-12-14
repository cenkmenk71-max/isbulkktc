"use server";

/**
 * Keep the client-importable Server Action reference free of the implementation's
 * server-only dependency graph. The real handler is loaded only when submitted.
 */
export async function createPackagePaymentRequestAction(
  formData: FormData,
): Promise<void> {
  const { createPackagePaymentRequestAction: handleRequest } = await import(
    "@/features/billing/package-request-actions"
  );
  await handleRequest(formData);
}
