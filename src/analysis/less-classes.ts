import { requireWechatMpShared } from '../support/shared';

const lessClasses = requireWechatMpShared('less-classes');

export const LessClassStore = lessClasses.LessClassStore;
export const analyzeLessFile = lessClasses.analyzeLessFile;
export const collectLessClassDefinitions = lessClasses.collectLessClassDefinitions;
export const collectLessClassNames = lessClasses.collectLessClassNames;
export const createAliasLessPlugin = lessClasses.createAliasLessPlugin;
export const getNodeModulesSearchPaths = lessClasses.getNodeModulesSearchPaths;
export const parseLessSync = lessClasses.parseLessSync;
export const renderLessSync = lessClasses.renderLessSync;
export const resolveAliasPath = lessClasses.resolveAliasPath;
