import { isActiveScopeItem } from "./scope-archive";

export function appearsOnCustomerQuote(item: {
  customerVisible?: boolean;
  archived?: boolean;
}) {
  return isActiveScopeItem(item) && item.customerVisible !== false;
}
