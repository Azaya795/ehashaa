export async function openImage(file) {
  try {
    return await createImageBitmap(file)
  } catch {
    const image = new Image()
    const url = URL.createObjectURL(file)
    try {
      image.src = url
      await image.decode()
      return image
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}
