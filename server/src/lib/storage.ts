import { supabase } from "./supabase";

export const BUCKET = "documents"; // private bucket, created in migration 0002

export async function uploadPdf(key: string, data: Buffer): Promise<void> {
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(key, data, { contentType: "application/pdf", upsert: true });
  if (error) throw new Error(`storage upload failed: ${error.message}`);
}

export async function downloadPdf(key: string): Promise<Buffer> {
  const { data, error } = await supabase.storage.from(BUCKET).download(key);
  if (error || !data) throw new Error(`storage download failed: ${error?.message ?? "not found"}`);
  return Buffer.from(await data.arrayBuffer());
}

export async function removePdf(key: string): Promise<void> {
  await supabase.storage.from(BUCKET).remove([key]); // missing objects are not an error
}

// Short-lived link the app can open in a browser / PDF viewer. Returns null if the file isn't stored.
export async function signedUrl(key: string, expiresIn = 600): Promise<string | null> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(key, expiresIn);
  return error || !data ? null : data.signedUrl;
}
