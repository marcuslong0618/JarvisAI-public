// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

#ifndef IosGitBridge_h
#define IosGitBridge_h

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

BOOL IosGitBridgeIsAvailable(void);
NSString *_Nullable IosGitBridgeVersionString(void);
int IosGitBridgeExecute(
  NSArray<NSString *> *args,
  NSString *cwdPath,
  NSString *workspaceRootPath,
  NSDictionary<NSString *, NSString *> *env,
  void (^onStdout)(NSString *chunk),
  void (^onStderr)(NSString *chunk)
);

NS_ASSUME_NONNULL_END

#endif /* IosGitBridge_h */
