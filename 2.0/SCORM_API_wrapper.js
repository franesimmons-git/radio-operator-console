var pipwerks = pipwerks || {};

pipwerks.UTILS = {};

pipwerks.SCORM = {
    version: "1.2",            // Target SCORM version: "1.2" or "2004". MUST match imsmanifest.xml's <schemaversion>.
    handleCompletionStatus: true,
    handleExitMode: true,
    handleBeforeUnload: true,  // auto commit+terminate if the learner closes the tab without a clean quit()
    maxSearchDepth: 500,       // safety limit when climbing the frame hierarchy
    API: { handle: null, isFound: false },
    connection: { isActive: false },
    data: { completionStatus: null, exitStatus: null },
    debug: { isActive: true }
};

pipwerks.UTILS.trace = function(msg) {
    if (pipwerks.SCORM.debug.isActive && window.console && window.console.log) {
        window.console.log(msg);
    }
};

// ---------------------------------------------------------------------------
// API discovery
// ---------------------------------------------------------------------------

pipwerks.SCORM.API.find = function(win) {
    var API = null,
        findAttempts = 0,
        maxAttempts = pipwerks.SCORM.maxSearchDepth,
        apiPropertyName = (pipwerks.SCORM.version === "2004") ? "API_1484_11" : "API";

    while (win && !win[apiPropertyName] && win.parent && win.parent !== win && findAttempts < maxAttempts) {
        findAttempts++;
        win = win.parent;
    }

    if (win && win[apiPropertyName]) {
        API = win[apiPropertyName];
    }

    return API;
};

pipwerks.SCORM.API.get = function() {
    var API = pipwerks.SCORM.API.find(window);

    // Some LMS launch links open the course in a separate pop-up window;
    // check the opener chain if the parent chain didn't turn up anything.
    if (!API && window.opener && window.opener !== window) {
        API = pipwerks.SCORM.API.find(window.opener);
    }

    if (API) {
        pipwerks.SCORM.API.isFound = true;
        pipwerks.SCORM.API.handle = API;
    } else {
        pipwerks.UTILS.trace("SCORM API adapter not found (looking for version: " + pipwerks.SCORM.version + ").");
    }

    return API;
};

// ---------------------------------------------------------------------------
// Error reporting (was entirely missing)
// ---------------------------------------------------------------------------

pipwerks.SCORM.debug.getCode = function() {
    var API = pipwerks.SCORM.API.handle, code = 0;
    if (API) {
        code = parseInt(API.GetLastError ? API.GetLastError() : API.LMSGetLastError(), 10);
    }
    return code;
};

pipwerks.SCORM.debug.getInfo = function(errorCode) {
    var API = pipwerks.SCORM.API.handle, info = "";
    if (API) {
        info = API.GetErrorString ? API.GetErrorString(errorCode) : API.LMSGetErrorString(errorCode);
    }
    return info;
};

pipwerks.SCORM.debug.getDiagnosticInfo = function(errorCode) {
    var API = pipwerks.SCORM.API.handle, info = "";
    if (API) {
        info = API.GetDiagnostic ? API.GetDiagnostic(errorCode) : API.LMSGetDiagnostic(errorCode);
    }
    return info;
};

pipwerks.SCORM.debug.logLastError = function(action) {
    var code = pipwerks.SCORM.debug.getCode();
    if (code !== 0) {
        pipwerks.UTILS.trace(
            action + " failed — error " + code + ": " + pipwerks.SCORM.debug.getInfo(code) +
            " (" + pipwerks.SCORM.debug.getDiagnosticInfo(code) + ")"
        );
    }
    return code;
};

// ---------------------------------------------------------------------------
// Core session calls
// ---------------------------------------------------------------------------

pipwerks.SCORM.init = function() {
    var success = false,
        SCORM = pipwerks.SCORM,
        API;

    if (!SCORM.connection.isActive) {
        API = SCORM.API.get();

        if (SCORM.API.isFound && API) {
            success = API.Initialize ? (API.Initialize("") === "true") : (API.LMSInitialize("") === "true");

            if (success) {
                SCORM.connection.isActive = true;

                if (SCORM.handleCompletionStatus) {
                    var statusParam = (SCORM.version === "2004") ? "cmi.completion_status" : "cmi.core.lesson_status",
                        currentStatus = SCORM.get(statusParam);

                    SCORM.data.completionStatus = currentStatus;

                    if (currentStatus === "not attempted" || currentStatus === "") {
                        SCORM.set(statusParam, "incomplete");
                    }
                }

                if (SCORM.handleBeforeUnload) {
                    window.addEventListener("beforeunload", pipwerks.SCORM._autoCommitAndQuit);
                }
            } else {
                SCORM.debug.logLastError("Initialize");
            }
        }
    }

    return success;
};

pipwerks.SCORM.get = function(param) {
    var SCORM = pipwerks.SCORM,
        API,
        value = "";

    if (SCORM.connection.isActive) {
        API = SCORM.API.get();
        if (API) {
            value = API.GetValue ? API.GetValue(param) : API.LMSGetValue(param);
        }
    }

    return value;
};

pipwerks.SCORM.set = function(param, val) {
    var success = false,
        SCORM = pipwerks.SCORM,
        API;

    if (SCORM.connection.isActive) {
        API = SCORM.API.get();
        if (API) {
            success = API.SetValue ? (API.SetValue(param, val) === "true") : (API.LMSSetValue(param, val) === "true");
            if (!success) {
                SCORM.debug.logLastError("SetValue(" + param + ")");
            }
        }
    } else {
        pipwerks.UTILS.trace("SCORM.set(" + param + ") called before init() established a connection.");
    }

    return success;
};

pipwerks.SCORM.save = function() {
    var success = false,
        SCORM = pipwerks.SCORM,
        API;

    if (SCORM.connection.isActive) {
        API = SCORM.API.get();
        if (API) {
            success = API.Commit ? (API.Commit("") === "true") : (API.LMSCommit("") === "true");
            if (!success) {
                SCORM.debug.logLastError("Commit");
            }
        }
    }

    return success;
};

pipwerks.SCORM.quit = function() {
    var success = false,
        SCORM = pipwerks.SCORM,
        API;

    if (SCORM.connection.isActive) {
        API = SCORM.API.get();
        if (API) {

            if (SCORM.handleExitMode && !SCORM.data.exitStatus) {
                var exitParam = (SCORM.version === "2004") ? "cmi.exit" : "cmi.core.exit",
                    exitValue = (SCORM.version === "2004") ? "normal" : "";
                SCORM.set(exitParam, exitValue);
                SCORM.data.exitStatus = exitValue;
            }

            SCORM.save();

            success = API.Terminate ? (API.Terminate("") === "true") : (API.LMSFinish("") === "true");

            if (success) {
                SCORM.connection.isActive = false;
                if (SCORM.handleBeforeUnload) {
                    window.removeEventListener("beforeunload", pipwerks.SCORM._autoCommitAndQuit);
                }
            } else {
                SCORM.debug.logLastError("Terminate");
            }
        }
    }

    return success;
};

// Safety net: if the learner closes the tab/browser without triggering a
// clean quit() (e.g. no "Finish" button clicked), commit and terminate
// automatically so progress isn't lost.
pipwerks.SCORM._autoCommitAndQuit = function() {
    if (pipwerks.SCORM.connection.isActive) {
        pipwerks.SCORM.save();
        pipwerks.SCORM.quit();
    }
};
