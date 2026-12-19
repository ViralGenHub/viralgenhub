import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'ViralGenHub',
  slug: 'viralgenhub',
  scheme: 'viralgenhub',
  version: '1.0.0',
  orientation: 'portrait',
  platforms: ['ios', 'android'],
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: 'com.viralgenhub.app',
    supportsTablet: false,
    associatedDomains: ['applinks:app.viralgenhub.com'],
    infoPlist: {
      NSCameraUsageDescription:
        'ViralGenHub uses the camera when you take a photo or video to attach to a post.',
      NSPhotoLibraryUsageDescription:
        'ViralGenHub reads your photos and videos so you can attach them to posts.',
      NSMicrophoneUsageDescription:
        'ViralGenHub uses the microphone when you record a video to attach to a post.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'com.viralgenhub.app',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#6b3cc5',
    },
    permissions: [
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.USE_BIOMETRIC',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [{ scheme: 'https', host: 'app.viralgenhub.com' }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-web-browser',
    [
      'expo-splash-screen',
      {
        image: './assets/splash.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#6b3cc5',
      },
    ],
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#8b6cff',
        defaultChannel: 'Posts',
      },
    ],
    [
      'expo-local-authentication',
      { faceIDPermission: 'ViralGenHub uses Face ID to unlock the app when app lock is on.' },
    ],
    [
      'expo-share-intent',
      {
        iosActivationRules: {
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsWebPageWithMaxCount: 1,
          NSExtensionActivationSupportsText: true,
          NSExtensionActivationSupportsImageWithMaxCount: 10,
          NSExtensionActivationSupportsMovieWithMaxCount: 5,
        },
        androidIntentFilters: ['text/*', 'image/*', 'video/*'],
        androidMultiIntentFilters: ['image/*', 'video/*'],
      },
    ],
  ],
  experiments: { typedRoutes: false },
};

export default config;
