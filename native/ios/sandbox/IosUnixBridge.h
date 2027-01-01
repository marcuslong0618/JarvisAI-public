// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

#ifndef IosUnixBridge_h
#define IosUnixBridge_h

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

BOOL IosUnixBridgeIsAvailable(void);
BOOL IosUnixBridgeCanExecute(NSString *commandName);
int IosUnixBridgeExecute(
  NSString *commandLine,
  NSString *cwdPath,
  NSDictionary<NSString *, NSString *> *env,
  void (^onStdout)(NSString *chunk),
  void (^onStderr)(NSString *chunk)
);

NS_ASSUME_NONNULL_END

#endif /* IosUnixBridge_h */
