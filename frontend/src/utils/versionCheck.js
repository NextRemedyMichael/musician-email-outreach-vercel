import { APP_VERSION, BUILD_ID, BUILD_DATE } from '../config/appVersion';

window.checkVersion = () => {
  console.log('🚀 Current Frontend Version Info:');
  console.table({
    APP_VERSION,
    BUILD_ID,
    BUILD_DATE
  });
  return { APP_VERSION, BUILD_ID, BUILD_DATE };
};

console.log(`✅ Loaded build ${APP_VERSION} (${BUILD_ID})`);

