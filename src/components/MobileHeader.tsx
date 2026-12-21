'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';

import { BackButton } from './BackButton';
import LibraryBrand from './LibraryBrand';
import { ThemeToggle } from './ThemeToggle';
import { UpdateNotification } from './UpdateNotification';
import { UserMenu } from './UserMenu';

interface MobileHeaderProps {
  showBackButton?: boolean;
  searchHref?: string;
  headerAction?: React.ReactNode;
}

const MobileHeader = ({ showBackButton = false, searchHref, headerAction }: MobileHeaderProps) => {
  return (
    <header className='library-mobile-header fixed inset-x-0 top-0 z-40 md:hidden'>
      <div className='flex h-14 items-center px-2'>
        {showBackButton && <BackButton />}
        <Link href='/' prefetch={false} className='mr-auto min-w-0 pl-1'><LibraryBrand /></Link>
        {searchHref && (
          <Link href={searchHref} className='app-icon-button' aria-label='搜索'>
            <Search size={20} />
          </Link>
        )}
        {headerAction}
        <ThemeToggle />
        <UserMenu />
        <UpdateNotification />
      </div>
    </header>
  );
};

export default MobileHeader;
