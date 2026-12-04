import { redirect } from 'next/navigation';

// Older duplicate of /customer/post-job; kept as a redirect so old links still work.
export default function LegacyJobRoute() {
  redirect('/customer/post-job');
}
