import { FC } from 'react';
import { clsx } from 'clsx';
import { hasExtension } from '@gitroom/helpers/utils/has.extension';
export const VideoOrImage: FC<{
  src: string;
  autoplay: boolean;
  isContain?: boolean;
  imageClassName?: string;
  videoClassName?: string;
  // Media the retention worker removed (30 days after its last published use,
  // or deleted by the user): the note to show instead of a broken file. `src`
  // is then the small thumbnail when there is one.
  expiredNote?: string;
}> = (props) => {
  const { src, autoplay, isContain, imageClassName, videoClassName } = props;
  if (props.expiredNote) {
    const isVideo = hasExtension(src, 'mp4');
    return (
      <div
        className="relative w-full h-full min-h-[80px] bg-newBgColorInner"
        data-testid="expired-media"
      >
        {!isVideo && (
          <img
            className={clsx(
              isContain ? 'object-contain' : 'object-cover',
              'w-full h-full opacity-50',
              imageClassName
            )}
            src={src}
          />
        )}
        <div className="absolute inset-x-0 bottom-0 bg-black/70 text-white text-[12px] px-[8px] py-[4px] text-center">
          {props.expiredNote}
        </div>
      </div>
    );
  }
  if (hasExtension(src, 'mp4')) {
    return (
      <video
        src={src}
        autoPlay={autoplay}
        className={clsx('w-full h-full', videoClassName)}
        muted={true}
        loop={true}
      />
    );
  }
  return (
    <img
      className={clsx(
        isContain ? 'object-contain' : 'object-cover',
        'w-full h-full',
        imageClassName
      )}
      src={src}
    />
  );
};
