export function cloudinaryMediaRoot() {
  const root = process.env.CLOUDINARY_MEDIA_ROOT?.trim() ||
    (process.env.NODE_ENV === 'production' ? undefined : 'technews/local');
  if (!root || !/^technews\/[a-z][a-z0-9-]*$/.test(root)) {
    throw new Error('CLOUDINARY_MEDIA_ROOT must be technews/<environment>');
  }
  return root;
}

export function avatarFolder(userId: { toString(): string }) {
  return cloudinaryMediaRoot() + '/users/' + userId + '/avatar';
}

export function postImageFolder(kind: 'thumbnail' | 'inline') {
  return cloudinaryMediaRoot() + '/posts/' + (kind === 'thumbnail' ? 'thumbnails' : 'inline');
}
