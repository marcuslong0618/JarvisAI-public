// Copyright 2027 JarvisAI Contributors
// Licensed under the Apache License, Version 2.0

#import "IosGitBridge.h"

#if __has_include(<git2.h>)
#import <git2.h>
#define JARVIS_HAS_LIBGIT2 1
#else
#define JARVIS_HAS_LIBGIT2 0
#endif

static void EnsureLibgit2Init(void) {
#if JARVIS_HAS_LIBGIT2
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    git_libgit2_init();
  });
#endif
}

BOOL IosGitBridgeIsAvailable(void) {
#if JARVIS_HAS_LIBGIT2
  return YES;
#else
  return NO;
#endif
}

NSString *_Nullable IosGitBridgeVersionString(void) {
#if !JARVIS_HAS_LIBGIT2
  return nil;
#else
  EnsureLibgit2Init();
  int major = 0, minor = 0, rev = 0;
  git_libgit2_version(&major, &minor, &rev);
  return [NSString stringWithFormat:@"libgit2 %d.%d.%d (iOS Native)", major, minor, rev];
#endif
}

#if JARVIS_HAS_LIBGIT2
static NSString *LastGitErrorMessage(void) {
  const git_error *err = git_error_last();
  if (err && err->message) {
    return [NSString stringWithUTF8String:err->message] ?: @"unknown git error";
  }
  return @"unknown git error";
}

static BOOL PathIsInsideRoot(NSString *candidate, NSString *root) {
  NSString *stdC = [candidate stringByStandardizingPath];
  NSString *stdR = [root stringByStandardizingPath];
  if ([stdC isEqualToString:stdR]) return YES;
  NSString *prefix = [stdR hasSuffix:@"/"] ? stdR : [stdR stringByAppendingString:@"/"];
  return [stdC hasPrefix:prefix];
}

static int PrintDiffLineCb(
  const git_diff_delta *delta,
  const git_diff_hunk *hunk,
  const git_diff_line *line,
  void *payload
) {
  (void)delta;
  (void)hunk;
  NSMutableString *buf = (__bridge NSMutableString *)payload;
  if (line->origin == GIT_DIFF_LINE_CONTEXT ||
      line->origin == GIT_DIFF_LINE_ADDITION ||
      line->origin == GIT_DIFF_LINE_DELETION) {
    [buf appendFormat:@"%c", line->origin];
  }
  NSString *text = [[NSString alloc] initWithBytes:line->content length:line->content_len encoding:NSUTF8StringEncoding];
  if (text) [buf appendString:text];
  return 0;
}

static int OpenRepoJailed(git_repository **outRepo, NSString *cwdPath, NSString *workspaceRootPath, void (^onStderr)(NSString *)) {
  git_buf discovered = {0};
  int rc = git_repository_discover(&discovered, cwdPath.UTF8String, 0, workspaceRootPath.UTF8String);
  if (rc != 0) {
    onStderr(@"fatal: not a git repository (or any parent up to workspace root)\n");
    return 128;
  }
  NSString *repoGitDir = [NSString stringWithUTF8String:discovered.ptr] ?: @"";
  git_buf_dispose(&discovered);
  if (!PathIsInsideRoot(repoGitDir, workspaceRootPath)) {
    onStderr(@"fatal: repository escapes workspace sandbox\n");
    return 128;
  }
  rc = git_repository_open(outRepo, repoGitDir.UTF8String);
  if (rc != 0) {
    onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
    return 128;
  }
  return 0;
}
#endif

int IosGitBridgeExecute(
  NSArray<NSString *> *args,
  NSString *cwdPath,
  NSString *workspaceRootPath,
  NSDictionary<NSString *, NSString *> *env,
  void (^onStdout)(NSString *chunk),
  void (^onStderr)(NSString *chunk)
) {
#if !JARVIS_HAS_LIBGIT2
  onStderr(@"git: Clibgit2.xcframework is not linked.\n");
  return 127;
#else
  EnsureLibgit2Init();

  if (args.count == 0 || [args[0] isEqualToString:@"--version"] || [args[0] isEqualToString:@"-v"]) {
    int major = 0, minor = 0, rev = 0;
    git_libgit2_version(&major, &minor, &rev);
    onStdout([NSString stringWithFormat:@"git (libgit2 %d.%d.%d, iOS Native)\n", major, minor, rev]);
    return 0;
  }

  NSString *sub = args[0];

  // git init [dir]
  if ([sub isEqualToString:@"init"]) {
    NSString *targetPath = cwdPath;
    if (args.count >= 2 && ![args[1] hasPrefix:@"-"]) {
      targetPath = [cwdPath stringByAppendingPathComponent:args[1]];
    }
    if (!PathIsInsideRoot(targetPath, workspaceRootPath)) {
      onStderr(@"fatal: init target escapes workspace sandbox\n");
      return 128;
    }
    git_repository *repo = NULL;
    int rc = git_repository_init(&repo, targetPath.UTF8String, 0);
    if (rc != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      return 128;
    }
    const char *path = git_repository_path(repo);
    onStdout([NSString stringWithFormat:@"Initialized empty Git repository in %s\n", path ?: ""]);
    git_repository_free(repo);
    return 0;
  }

  git_repository *repo = NULL;
  int openRc = OpenRepoJailed(&repo, cwdPath, workspaceRootPath, onStderr);
  if (openRc != 0) return openRc;

  // git status [-s|--short]
  if ([sub isEqualToString:@"status"]) {
    git_status_options opts = GIT_STATUS_OPTIONS_INIT;
    opts.show = GIT_STATUS_SHOW_INDEX_AND_WORKDIR;
    opts.flags = GIT_STATUS_OPT_INCLUDE_UNTRACKED | GIT_STATUS_OPT_RECURSE_UNTRACKED_DIRS;
    git_status_list *list = NULL;
    int rc = git_status_list_new(&list, repo, &opts);
    if (rc != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      git_repository_free(repo);
      return 128;
    }
    size_t count = git_status_list_entrycount(list);
    if (count == 0) {
      onStdout(@"nothing to commit, working tree clean\n");
    } else {
      NSMutableString *out = [NSMutableString string];
      for (size_t i = 0; i < count; i++) {
        const git_status_entry *e = git_status_byindex(list, i);
        char idx = ' ', wt = ' ';
        if (e->status & GIT_STATUS_INDEX_NEW) idx = 'A';
        else if (e->status & GIT_STATUS_INDEX_MODIFIED) idx = 'M';
        else if (e->status & GIT_STATUS_INDEX_DELETED) idx = 'D';
        else if (e->status & GIT_STATUS_INDEX_RENAMED) idx = 'R';

        if (e->status & GIT_STATUS_WT_NEW) { idx = '?'; wt = '?'; }
        else if (e->status & GIT_STATUS_WT_MODIFIED) wt = 'M';
        else if (e->status & GIT_STATUS_WT_DELETED) wt = 'D';
        else if (e->status & GIT_STATUS_WT_RENAMED) wt = 'R';

        const char *p = e->head_to_index ? e->head_to_index->new_file.path :
                        (e->index_to_workdir ? e->index_to_workdir->new_file.path : "");
        [out appendFormat:@"%c%c %s\n", idx, wt, p ?: ""];
      }
      onStdout(out);
    }
    git_status_list_free(list);
    git_repository_free(repo);
    return 0;
  }

  // git add <path|.|-A>
  if ([sub isEqualToString:@"add"]) {
    if (args.count < 2) {
      onStderr(@"Nothing specified, nothing added.\n");
      git_repository_free(repo);
      return 1;
    }
    git_index *index = NULL;
    if (git_repository_index(&index, repo) != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      git_repository_free(repo);
      return 128;
    }
    int rc = 0;
    for (NSUInteger i = 1; i < args.count; i++) {
      NSString *spec = args[i];
      if ([spec isEqualToString:@"."] || [spec isEqualToString:@"-A"] || [spec isEqualToString:@"--all"]) {
        char *paths[] = { "." };
        git_strarray arr = { paths, 1 };
        rc = git_index_add_all(index, &arr, GIT_INDEX_ADD_DEFAULT, NULL, NULL);
      } else {
        if ([spec containsString:@".."] || [spec hasPrefix:@"/"]) {
          onStderr([NSString stringWithFormat:@"fatal: invalid path '%@'\n", spec]);
          git_index_free(index);
          git_repository_free(repo);
          return 128;
        }
        rc = git_index_add_bypath(index, spec.UTF8String);
      }
      if (rc != 0) break;
    }
    if (rc == 0) rc = git_index_write(index);
    git_index_free(index);
    git_repository_free(repo);
    if (rc != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      return 128;
    }
    return 0;
  }

  // git commit -m <msg>
  if ([sub isEqualToString:@"commit"]) {
    NSString *msg = nil;
    for (NSUInteger i = 1; i < args.count; i++) {
      if ([args[i] isEqualToString:@"-m"] && i + 1 < args.count) {
        msg = args[i + 1];
        i += 1;
      }
    }
    if (msg.length == 0) {
      onStderr(@"error: commit requires -m <message>\n");
      git_repository_free(repo);
      return 1;
    }
    git_index *index = NULL;
    if (git_repository_index(&index, repo) != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      git_repository_free(repo);
      return 128;
    }
    git_oid treeId;
    int rc = git_index_write_tree(&treeId, index);
    git_index_free(index);
    if (rc != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      git_repository_free(repo);
      return 128;
    }
    git_tree *tree = NULL;
    rc = git_tree_lookup(&tree, repo, &treeId);
    if (rc != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      git_repository_free(repo);
      return 128;
    }

    NSString *authorName = env[@"GIT_AUTHOR_NAME"] ?: @"JarvisAI";
    NSString *authorEmail = env[@"GIT_AUTHOR_EMAIL"] ?: @"jarvis@local";
    git_signature *sig = NULL;
    rc = git_signature_now(&sig, authorName.UTF8String, authorEmail.UTF8String);
    if (rc != 0) {
      git_tree_free(tree);
      git_repository_free(repo);
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      return 128;
    }

    git_oid parentOid;
    git_commit *parentCommit = NULL;
    const git_commit *parents[1] = { NULL };
    size_t parentCount = 0;
    if (git_reference_name_to_id(&parentOid, repo, "HEAD") == 0 &&
        git_commit_lookup(&parentCommit, repo, &parentOid) == 0) {
      parents[0] = parentCommit;
      parentCount = 1;
    }

    git_oid commitId;
    rc = git_commit_create(&commitId, repo, "HEAD", sig, sig, NULL, msg.UTF8String, tree, parentCount, parents);
    if (parentCommit) git_commit_free(parentCommit);
    git_signature_free(sig);
    git_tree_free(tree);
    git_repository_free(repo);

    if (rc != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      return 128;
    }
    char hex[8] = {0};
    git_oid_tostr(hex, sizeof(hex), &commitId);
    onStdout([NSString stringWithFormat:@"[%s] %@\n", hex, msg]);
    return 0;
  }

  // git log [-n N] [--oneline]
  if ([sub isEqualToString:@"log"]) {
    int limit = 10;
    for (NSUInteger i = 1; i < args.count; i++) {
      if ([args[i] isEqualToString:@"-n"] && i + 1 < args.count) {
        limit = MAX(1, MIN(100, args[i + 1].intValue));
        i += 1;
      }
    }
    git_revwalk *walk = NULL;
    if (git_revwalk_new(&walk, repo) != 0 || git_revwalk_push_head(walk) != 0) {
      if (walk) git_revwalk_free(walk);
      onStderr(@"fatal: your current branch does not have any commits yet\n");
      git_repository_free(repo);
      return 128;
    }
    git_revwalk_sorting(walk, GIT_SORT_TIME);
    NSMutableString *out = [NSMutableString string];
    git_oid oid;
    int shown = 0;
    while (shown < limit && git_revwalk_next(&oid, walk) == 0) {
      git_commit *commit = NULL;
      if (git_commit_lookup(&commit, repo, &oid) == 0) {
        char hex[8] = {0};
        git_oid_tostr(hex, sizeof(hex), &oid);
        const char *summary = git_commit_summary(commit);
        [out appendFormat:@"%s %s\n", hex, summary ?: ""];
        git_commit_free(commit);
        shown++;
      }
    }
    git_revwalk_free(walk);
    git_repository_free(repo);
    onStdout(out);
    return 0;
  }

  // git diff [--cached|--staged]
  if ([sub isEqualToString:@"diff"]) {
    BOOL staged = NO;
    for (NSUInteger i = 1; i < args.count; i++) {
      if ([args[i] isEqualToString:@"--cached"] || [args[i] isEqualToString:@"--staged"]) {
        staged = YES;
      }
    }
    git_diff *diff = NULL;
    int rc = 0;
    if (staged) {
      git_object *headObj = NULL;
      git_tree *headTree = NULL;
      if (git_revparse_single(&headObj, repo, "HEAD^{tree}") == 0) {
        headTree = (git_tree *)headObj;
      }
      rc = git_diff_tree_to_index(&diff, repo, headTree, NULL, NULL);
      if (headObj) git_object_free(headObj);
    } else {
      rc = git_diff_index_to_workdir(&diff, repo, NULL, NULL);
    }
    if (rc != 0) {
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      git_repository_free(repo);
      return 128;
    }
    NSMutableString *out = [NSMutableString string];
    git_diff_print(diff, GIT_DIFF_FORMAT_PATCH, PrintDiffLineCb, (__bridge void *)out);
    git_diff_free(diff);
    git_repository_free(repo);
    onStdout(out);
    return 0;
  }

  // git branch [<new-branch>]
  if ([sub isEqualToString:@"branch"]) {
    if (args.count >= 2 && ![args[1] hasPrefix:@"-"]) {
      git_object *headObj = NULL;
      git_commit *headCommit = NULL;
      if (git_revparse_single(&headObj, repo, "HEAD") != 0) {
        onStderr(@"fatal: not a valid object name: 'HEAD'\n");
        git_repository_free(repo);
        return 128;
      }
      headCommit = (git_commit *)headObj;
      git_reference *newRef = NULL;
      int rc = git_branch_create(&newRef, repo, args[1].UTF8String, headCommit, 0);
      if (newRef) git_reference_free(newRef);
      git_object_free(headObj);
      git_repository_free(repo);
      if (rc != 0) {
        onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
        return 128;
      }
      return 0;
    }
    git_branch_iterator *it = NULL;
    if (git_branch_iterator_new(&it, repo, GIT_BRANCH_LOCAL) != 0) {
      git_repository_free(repo);
      onStderr([NSString stringWithFormat:@"fatal: %@\n", LastGitErrorMessage()]);
      return 128;
    }
    NSMutableString *out = [NSMutableString string];
    git_reference *ref = NULL;
    git_branch_t btype;
    while (git_branch_next(&ref, &btype, it) == 0) {
      const char *name = NULL;
      git_branch_name(&name, ref);
      int isHead = git_branch_is_head(ref);
      [out appendFormat:@"%s%s\n", isHead == 1 ? "* " : "  ", name ?: ""];
      git_reference_free(ref);
    }
    git_branch_iterator_free(it);
    git_repository_free(repo);
    onStdout(out);
    return 0;
  }

  git_repository_free(repo);
  onStderr([NSString stringWithFormat:@"git: subcommand '%@' is not supported in built-in libgit2 subset yet.\n", sub]);
  return 1;
#endif
}
