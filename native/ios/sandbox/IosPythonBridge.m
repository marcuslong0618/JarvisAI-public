// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

#import "IosPythonBridge.h"

#if __has_include(<Python/Python.h>)
#import <Python/Python.h>
#define JARVIS_HAS_PYTHON_FRAMEWORK 1
#else
#define JARVIS_HAS_PYTHON_FRAMEWORK 0
#endif

static dispatch_queue_t gPythonSerialQueue = nil;
static BOOL gPythonInitialized = NO;
static NSString *gPythonVersionString = nil;
static NSString *gPythonInitError = nil;

static dispatch_queue_t JarvisPythonQueue(void) {
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    gPythonSerialQueue = dispatch_queue_create("com.jarvisai.sandbox.ios.python", DISPATCH_QUEUE_SERIAL);
  });
  return gPythonSerialQueue;
}

BOOL IosPythonBridgeIsAvailable(void) {
#if JARVIS_HAS_PYTHON_FRAMEWORK
  return YES;
#else
  return NO;
#endif
}

BOOL IosPythonBridgeInitialize(
  NSString *pythonHome,
  NSString *_Nullable libDynloadPath,
  NSError *_Nullable *_Nullable error
) {
#if !JARVIS_HAS_PYTHON_FRAMEWORK
  if (error) {
    *error = [NSError errorWithDomain:@"com.jarvisai.sandbox.python"
                                 code:1
                             userInfo:@{NSLocalizedDescriptionKey: @"Python.xcframework is not linked."}];
  }
  return NO;
#else
  __block BOOL ok = NO;
  __block NSString *errMsg = nil;
  dispatch_sync(JarvisPythonQueue(), ^{
    if (gPythonInitialized) {
      ok = YES;
      return;
    }

    PyConfig config;
    PyConfig_InitIsolatedConfig(&config);
    config.install_signal_handlers = 0;
    config.parse_argv = 0;
    config.use_environment = 0;
    config.site_import = 0;
    config.write_bytecode = 0;

    PyStatus status = PyConfig_SetBytesString(&config, &config.home, pythonHome.UTF8String);
    if (PyStatus_Exception(status)) {
      errMsg = [NSString stringWithFormat:@"Failed to set PYTHONHOME: %s", status.err_msg ?: "unknown"];
      PyConfig_Clear(&config);
      gPythonInitError = errMsg;
      return;
    }

    NSString *stdLibPath = [pythonHome stringByAppendingPathComponent:@"lib/python3.12"];
    config.module_search_paths_set = 1;
    status = PyWideStringList_Append(&config.module_search_paths, Py_DecodeLocale(stdLibPath.UTF8String, NULL));
    if (!PyStatus_Exception(status) && libDynloadPath.length > 0) {
      status = PyWideStringList_Append(&config.module_search_paths, Py_DecodeLocale(libDynloadPath.UTF8String, NULL));
    }
    if (PyStatus_Exception(status)) {
      errMsg = [NSString stringWithFormat:@"Failed to set module search paths: %s", status.err_msg ?: "unknown"];
      PyConfig_Clear(&config);
      gPythonInitError = errMsg;
      return;
    }

    status = Py_InitializeFromConfig(&config);
    PyConfig_Clear(&config);
    if (PyStatus_Exception(status)) {
      errMsg = [NSString stringWithFormat:@"Py_InitializeFromConfig failed: %s", status.err_msg ?: "unknown"];
      gPythonInitError = errMsg;
      return;
    }

    const char *rawVer = Py_GetVersion();
    NSString *shortVer = @"3.12";
    if (rawVer != NULL) {
      NSString *full = [NSString stringWithUTF8String:rawVer] ?: @"3.12";
      NSArray<NSString *> *parts = [full componentsSeparatedByString:@" "];
      if (parts.count > 0 && parts[0].length > 0) {
        shortVer = parts[0];
      }
    }
    gPythonVersionString = [NSString stringWithFormat:@"Python %@ (iOS Native)", shortVer];
    gPythonInitialized = YES;
    gPythonInitError = nil;

    // Release GIL so background callers acquire it cleanly with PyGILState_Ensure.
    PyEval_SaveThread();
    ok = YES;
  });

  if (!ok && error) {
    *error = [NSError errorWithDomain:@"com.jarvisai.sandbox.python"
                                 code:2
                             userInfo:@{NSLocalizedDescriptionKey: errMsg ?: @"Python initialization failed."}];
  }
  return ok;
#endif
}

NSString *_Nullable IosPythonBridgeVersionString(void) {
#if !JARVIS_HAS_PYTHON_FRAMEWORK
  return nil;
#else
  __block NSString *ver = nil;
  dispatch_sync(JarvisPythonQueue(), ^{
    ver = gPythonVersionString;
  });
  return ver;
#endif
}

int IosPythonBridgeExecute(
  NSArray<NSString *> *args,
  NSString *cwdPath,
  NSDictionary<NSString *, NSString *> *env,
  BOOL (^shouldStop)(void),
  void (^onStdout)(NSString *chunk),
  void (^onStderr)(NSString *chunk)
) {
#if !JARVIS_HAS_PYTHON_FRAMEWORK
  onStderr(@"python3: Python.xcframework is not linked.\n");
  return 127;
#else
  __block int exitCode = 1;
  dispatch_sync(JarvisPythonQueue(), ^{
    if (!gPythonInitialized) {
      onStderr([NSString stringWithFormat:@"python3: runtime not initialized (%@)\n", gPythonInitError ?: @"missing stdlib"]);
      exitCode = 1;
      return;
    }
    if (shouldStop()) {
      onStderr(@"python3: cancelled before start\n");
      exitCode = 130;
      return;
    }

    PyGILState_STATE gil = PyGILState_Ensure();
    PyObject *mainModule = PyImport_AddModule("__main__");
    PyObject *globalsDict = mainModule ? PyModule_GetDict(mainModule) : NULL;
    if (!globalsDict) {
      PyGILState_Release(gil);
      onStderr(@"python3: failed to access __main__\n");
      exitCode = 1;
      return;
    }

    // Build payload JSON to pass safely into Python without shell escaping bugs.
    NSDictionary *payload = @{
      @"args": args ?: @[],
      @"cwd": cwdPath ?: NSTemporaryDirectory(),
      @"env": env ?: @{},
    };
    NSData *payloadData = [NSJSONSerialization dataWithJSONObject:payload options:0 error:nil];
    NSString *payloadJson = payloadData ? [[NSString alloc] initWithData:payloadData encoding:NSUTF8StringEncoding] : @"{}";

    PyObject *pyPayload = PyUnicode_FromString(payloadJson.UTF8String);
    PyDict_SetItemString(globalsDict, "__jarvis_payload_json__", pyPayload);
    Py_XDECREF(pyPayload);

    static const char *kHarness =
      "import io, json, os, sys, traceback\n"
      "__jarvis_out__ = ''\n"
      "__jarvis_err__ = ''\n"
      "__jarvis_exit__ = 0\n"
      "_payload = json.loads(__jarvis_payload_json__)\n"
      "_args = list(_payload.get('args', []))\n"
      "_cwd = _payload.get('cwd', '')\n"
      "_env = _payload.get('env', {})\n"
      "_old_stdout, _old_stderr = sys.stdout, sys.stderr\n"
      "_old_argv = list(sys.argv)\n"
      "_old_cwd = None\n"
      "_buf_out = io.StringIO()\n"
      "_buf_err = io.StringIO()\n"
      "sys.stdout = _buf_out\n"
      "sys.stderr = _buf_err\n"
      "try:\n"
      "    _old_cwd = os.getcwd()\n"
      "except Exception:\n"
      "    _old_cwd = None\n"
      "try:\n"
      "    if _cwd and os.path.isdir(_cwd):\n"
      "        os.chdir(_cwd)\n"
      "    for _k, _v in _env.items():\n"
      "        if _k not in ('PYTHONHOME', 'PYTHONPATH', 'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH'):\n"
      "            os.environ[str(_k)] = str(_v)\n"
      "    if not _args or _args[0] in ('-V', '--version'):\n"
      "        if _args and _args[0] in ('-V', '--version'):\n"
      "            sys.stdout.write(f'Python {sys.version.split()[0]}\\n')\n"
      "        else:\n"
      "            sys.stdout.write(f'Python {sys.version.split()[0]} (iOS Native)\\n')\n"
      "    elif _args[0] == '-c':\n"
      "        if len(_args) < 2:\n"
      "            sys.stderr.write('Argument expected for the -c option\\n')\n"
      "            __jarvis_exit__ = 2\n"
      "        else:\n"
      "            _code = _args[1]\n"
      "            sys.argv = ['-c'] + _args[2:]\n"
      "            _ns = {'__name__': '__main__', '__package__': None}\n"
      "            exec(compile(_code, '<string>', 'exec'), _ns)\n"
      "    else:\n"
      "        _script = _args[0]\n"
      "        if not os.path.isabs(_script):\n"
      "            _script = os.path.join(os.getcwd(), _script)\n"
      "        if not os.path.isfile(_script):\n"
      "            sys.stderr.write(f\"python3: can't open file '{_args[0]}': No such file or directory\\n\")\n"
      "            __jarvis_exit__ = 2\n"
      "        else:\n"
      "            with open(_script, 'r', encoding='utf-8') as _f:\n"
      "                _src = _f.read()\n"
      "            sys.argv = [_script] + _args[1:]\n"
      "            _ns = {'__name__': '__main__', '__file__': _script, '__package__': None}\n"
      "            exec(compile(_src, _script, 'exec'), _ns)\n"
      "except SystemExit as _se:\n"
      "    _c = _se.code\n"
      "    if _c is None:\n"
      "        __jarvis_exit__ = 0\n"
      "    elif isinstance(_c, int):\n"
      "        __jarvis_exit__ = int(_c)\n"
      "    else:\n"
      "        sys.stderr.write(str(_c) + '\\n')\n"
      "        __jarvis_exit__ = 1\n"
      "except BaseException:\n"
      "    traceback.print_exc(file=sys.stderr)\n"
      "    __jarvis_exit__ = 1\n"
      "finally:\n"
      "    sys.stdout = _old_stdout\n"
      "    sys.stderr = _old_stderr\n"
      "    sys.argv = _old_argv\n"
      "    if _old_cwd and os.path.isdir(_old_cwd):\n"
      "        try:\n"
      "            os.chdir(_old_cwd)\n"
      "        except Exception:\n"
      "            pass\n"
      "    __jarvis_out__ = _buf_out.getvalue()\n"
      "    __jarvis_err__ = _buf_err.getvalue()\n";

    int rc = PyRun_SimpleString(kHarness);
    if (rc != 0) {
      PyErr_Print();
      PyGILState_Release(gil);
      onStderr(@"python3: internal harness execution error\n");
      exitCode = 1;
      return;
    }

    PyObject *pyOut = PyDict_GetItemString(globalsDict, "__jarvis_out__");
    PyObject *pyErr = PyDict_GetItemString(globalsDict, "__jarvis_err__");
    PyObject *pyExit = PyDict_GetItemString(globalsDict, "__jarvis_exit__");

    NSString *outStr = @"";
    NSString *errStr = @"";
    if (pyOut && PyUnicode_Check(pyOut)) {
      const char *cOut = PyUnicode_AsUTF8(pyOut);
      if (cOut) outStr = [NSString stringWithUTF8String:cOut] ?: @"";
    }
    if (pyErr && PyUnicode_Check(pyErr)) {
      const char *cErr = PyUnicode_AsUTF8(pyErr);
      if (cErr) errStr = [NSString stringWithUTF8String:cErr] ?: @"";
    }
    exitCode = (pyExit && PyLong_Check(pyExit)) ? (int)PyLong_AsLong(pyExit) : 0;

    // Clean up temporary keys
    PyDict_DelItemString(globalsDict, "__jarvis_payload_json__");
    PyDict_DelItemString(globalsDict, "__jarvis_out__");
    PyDict_DelItemString(globalsDict, "__jarvis_err__");
    PyDict_DelItemString(globalsDict, "__jarvis_exit__");

    PyGILState_Release(gil);

    if (outStr.length > 0) {
      onStdout(outStr);
    }
    if (errStr.length > 0) {
      onStderr(errStr);
    }
  });
  return exitCode;
#endif
}
