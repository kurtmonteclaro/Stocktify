import {storage} from './auth'
import {check} from './db'

export async function uploadPrivateFile(path: string, data: Buffer, contentType: string) {
  const { error } = await storage().upload(path, data, { contentType, upsert: false })
  check(!error, 'The image upload failed.', 502)
}

export async function privateFileExists(path: string): Promise<boolean> {
  const file = await storage().exists(path)
  return Boolean(file.data && !file.error)
}

export async function getPrivateFileUrl(path: string, expiresInSeconds = 300): Promise<string> {
  const { data } = await storage().createSignedUrl(path, expiresInSeconds)
  check(data?.signedUrl, 'File unavailable.', 404)
  return data.signedUrl
}
