// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

#import "IosUnixBridge.h"
#import <unistd.h>

#if __has_include(<ios_system/ios_system.h>)
#import <ios_system/ios_system.h>
#define JARVIS_HAS_IOS_SYSTEM 1
#else
#define JARVIS_HAS_IOS_SYSTEM 0
#endif

static dispatch_queue_t gUnixSerialQueue = nil;

static dispatch_queue_t JarvisUnixQueue(void) {
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    gUnixSerialQueue = dispatch_queue_create("com.jarvisai.sandbox.ios.unix", DISPATCH_QUEUE_SERIAL);
  });
  return gUnixSerialQueue;
}

static void EnsureIosSystemInit(void) {
#if JARVIS_HAS_IOS_SYSTEM
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    initializeEnvironment();
    joinMainThread = true;
  });
#endif
}

BOOL IosUnixBridgeIsAvailable(void) {
#if JARVIS_HAS_IOS_SYSTEM
  return YES;
#else
  return NO;
#endif
}

BOOL IosUnixBridgeCanExecute(NSString *commandName) {
#if !JARVIS_HAS_IOS_SYSTEM
  (void)commandName;
  return NO;
#else
  EnsureIosSystemInit();
  if (commandName.length == 0) return NO;
  return ios_executable(commandName.UTF8String) != 0;
#endif
}

int IosUnixBridgeExecute(
  NSString *commandLine,
  NSString *cwdPath,
  NSDictionary<NSString *, NSString *> *env,
  void (^onStdout)(NSString *chunk),
  void (^onStderr)(NSString *chunk)
) {
#if !JARVIS_HAS_IOS_SYSTEM
  (void)commandLine;
  (void)cwdPath;
  (void)env;
  onStderr(@"ios_system.xcframework is not linked.\n");
  return 127;
#else
  __block int exitCode = 1;
  dispatch_sync(JarvisUnixQueue(), ^{
    EnsureIosSystemInit();

    int outPipe[2] = {-1, -1};
    int errPipe[2] = {-1, -1};
    if (pipe(outPipe) != 0 || pipe(errPipe) != 0) {
      if (outPipe[0] >= 0) close(outPipe[0]);
      if (outPipe[1] >= 0) close(outPipe[1]);
      if (errPipe[0] >= 0) close(errPipe[0]);
      if (errPipe[1] >= 0) close(errPipe[1]);
      onStderr(@"ios_system: failed to create output pipes.\n");
      exitCode = 1;
      return;
    }

    FILE *savedIn = thread_stdin;
    FILE *savedOut = thread_stdout;
    FILE *savedErr = thread_stderr;

    FILE *writeOut = fdopen(outPipe[1], "w");
    FILE *writeErr = fdopen(errPipe[1], "w");
    thread_stdout = writeOut;
    thread_stderr = writeErr;

    // Drain pipes concurrently to avoid deadlock on large output.
    dispatch_group_t grp = dispatch_group_create();
    NSMutableData *outData = [NSMutableData data];
    NSMutableData *errData = [NSMutableData data];
    dispatch_queue_t drainQ = dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0);

    int outReadFd = outPipe[0];
    int errReadFd = errPipe[0];

    dispatch_group_async(grp, drainQ, ^{
      uint8_t buf[4096];
      ssize_t n;
      while ((n = read(outReadFd, buf, sizeof(buf))) > 0) {
        [outData appendBytes:buf length:(NSUInteger)n];
      }
      close(outReadFd);
    });
    dispatch_group_async(grp, drainQ, ^{
      uint8_t buf[4096];
      ssize_t n;
      while ((n = read(errReadFd, buf, sizeof(buf))) > 0) {
        [errData appendBytes:buf length:(NSUInteger)n];
      }
      close(errReadFd);
    });

    char prevCwd[PATH_MAX] = {0};
    BOOL hasPrevCwd = getcwd(prevCwd, sizeof(prevCwd)) != NULL;
    if (cwdPath.length > 0) {
      chdir(cwdPath.UTF8String);
    }
    [env enumerateKeysAndObjectsUsingBlock:^(NSString *k, NSString *v, BOOL *stop) {
      (void)stop;
      if (![k isEqualToString:@"DYLD_INSERT_LIBRARIES"] && ![k isEqualToString:@"DYLD_LIBRARY_PATH"]) {
        ios_setenv(k.UTF8String, v.UTF8String, 1);
      }
    }];

    exitCode = ios_system(commandLine.UTF8String);

    if (writeOut) {
      fflush(writeOut);
      fclose(writeOut);
    }
    if (writeErr) {
      fflush(writeErr);
      fclose(writeErr);
    }
    thread_stdin = savedIn;
    thread_stdout = savedOut;
    thread_stderr = savedErr;
    if (hasPrevCwd) {
      chdir(prevCwd);
    }

    dispatch_group_wait(grp, dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC));

    if (outData.length > 0) {
      NSString *s = [[NSString alloc] initWithData:outData encoding:NSUTF8StringEncoding];
      if (s.length > 0) onStdout(s);
    }
    if (errData.length > 0) {
      NSString *s = [[NSString alloc] initWithData:errData encoding:NSUTF8StringEncoding];
      if (s.length > 0) onStderr(s);
    }
  });
  return exitCode;
#endif
}
