export async function exportNotice(
  destination: string,
  readName: (uri: string) => Promise<string | null>,
): Promise<string> {
  // The provider may rename a folder on collision. Its URI can be opaque.
  const name = await readName(destination).catch(() => null);
  return name?.trim()
    ? `Export verified and saved as ${name}.`
    : 'Export verified and saved in the selected location.';
}
