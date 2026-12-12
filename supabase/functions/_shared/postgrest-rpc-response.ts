export async function readPostgrestRpcResponse<T>(
  response: Response,
  functionName: string,
): Promise<T> {
  if (!response.ok) {
    throw new Error(`supabase_rpc_${functionName}_${response.status}`);
  }

  const responseText = await response.text();
  if (responseText.trim() === "") {
    return undefined as T;
  }

  return JSON.parse(responseText) as T;
}
