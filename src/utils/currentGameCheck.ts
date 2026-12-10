let movedAt = 0;

export function noteCurrentGameMoved() {
    movedAt = Date.now();
}

export function currentGameMovedSince(at: number): boolean {
    return movedAt >= at;
}

let checkOnNextMount = false;

export function checkCurrentGameOnNextMount() {
    checkOnNextMount = true;
}

export function takeCheckOnNextMount(): boolean {
    const due = checkOnNextMount;
    checkOnNextMount = false;
    return due;
}
