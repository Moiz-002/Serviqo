import { redirect } from 'next/navigation';

// Older duplicate of /customer/success; kept as a redirect so old links still work.
export default function LegacyJobRoute() {
  redirect('/customer/success');
}
