import { Metadata } from 'next';
import YouTubeManagementClient from '@/components/youtube/YouTubeManagementClient';

export const metadata: Metadata = {
  title: 'إدارة قناة YouTube - استوديو معجم | Muejam Studio',
  description: 'إدارة الربط مع منصة YouTube ونشر مقاطع الفيديو ومتابعة سجل الرفع في استوديو معجم.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function YouTubePage() {
  return <YouTubeManagementClient />;
}
