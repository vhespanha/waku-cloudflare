export default async function FailingPage(): Promise<never> {
  throw new Error('this page fails');
}

export const getConfig = async () => ({ render: 'static' }) as const;
