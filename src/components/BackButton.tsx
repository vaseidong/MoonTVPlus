import { ArrowLeft } from 'lucide-react';

export function BackButton() {
  return (
    <button
      onClick={() => window.history.back()}
      className='app-icon-button p-3'
      aria-label='返回'
    >
      <ArrowLeft className='h-5 w-5' />
    </button>
  );
}
