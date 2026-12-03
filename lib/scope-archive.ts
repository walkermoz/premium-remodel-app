/** Older scope rows are active until explicitly archived. */
export function isActiveScopeItem(item: { archived?: boolean }) {
  return item.archived !== true;
}
