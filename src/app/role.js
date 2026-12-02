/** admin (owner or Editor) / team (can write shared data, or not told) / tv (view-only). */
export function roleFor({ isOwner, canEdit, canWrite }) {
  if (isOwner || canEdit) return 'admin';
  if (canWrite === false) return 'tv';
  return 'team';
}
