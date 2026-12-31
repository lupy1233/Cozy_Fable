import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';

// Locul pastrat cat se incarca cererea: aceleasi masuri ca PictureHeader `over` / `card`, ca poza sa nu impinga nimic.
export function RequestSkeleton() {
  return (
    <LoadingRegion className="flex flex-col gap-8 lg:gap-10">
      <div className="max-sm:-mt-8 sm:mt-9 lg:grid lg:grid-cols-[58fr_42fr] lg:overflow-hidden lg:rounded-xl lg:bg-surface lg:shadow">
        <Skeleton className="h-[232px] rounded-none max-sm:-mx-4 sm:h-[300px] sm:rounded-xl lg:h-[400px] lg:rounded-none" />
        <div className="relative -mt-10 flex flex-col gap-3 rounded-xl bg-surface p-5 shadow-lg sm:mx-6 sm:-mt-16 sm:p-7 lg:mx-0 lg:mt-0 lg:justify-center lg:rounded-none lg:px-9 lg:py-8 lg:shadow-none">
          <Skeleton className="h-6 w-32 rounded-full" />
          <Skeleton className="h-9 w-4/5" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="mt-2 h-5 w-3/5" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="mt-2 h-12 w-full sm:w-56" />
        </div>
      </div>
      <Skeleton className="h-[260px] rounded-xl" />
    </LoadingRegion>
  );
}
