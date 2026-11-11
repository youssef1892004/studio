/**
 * Muejam Studio — Remotion Root
 *
 * Registers compositions for Remotion Player and Remotion Renderer.
 */

import React from 'react';
import { MotionGraphicsRemotionComposition } from './compositions/MotionGraphicsRemotionComposition';
import { RemotionMotionGraphicsProps } from './types';

export interface RemotionRootProps {
  props: RemotionMotionGraphicsProps;
}

export const RemotionRoot: React.FC<RemotionRootProps> = ({ props }) => {
  return (
    <MotionGraphicsRemotionComposition props={props} />
  );
};

