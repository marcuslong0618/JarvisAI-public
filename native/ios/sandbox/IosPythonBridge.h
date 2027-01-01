// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

#ifndef IosPythonBridge_h
#define IosPythonBridge_h

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

BOOL IosPythonBridgeIsAvailable(void);
BOOL IosPythonBridgeInitialize(NSString *pythonHome, NSString *_Nullable libDynloadPath, NSError *_Nullable *_Nullable error);
NSString *_Nullable IosPythonBridgeVersionString(void);
int IosPythonBridgeExecute(
  NSArray<NSString *> *args,
  NSString *cwdPath,
  NSDictionary<NSString *, NSString *> *env,
  BOOL (^shouldStop)(void),
  void (^onStdout)(NSString *chunk),
  void (^onStderr)(NSString *chunk)
);

NS_ASSUME_NONNULL_END

#endif /* IosPythonBridge_h */
