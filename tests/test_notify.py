from download_sorter.notify import ToastBatcher


class FakeTimers:
    def __init__(self):
        self.pending = []

    def schedule(self, delay, fn):
        self.pending.append(fn)

    def fire(self):
        fns, self.pending = self.pending, []
        for fn in fns:
            fn()


def make():
    shown = []
    t = FakeTimers()
    b = ToastBatcher(show=lambda title, body, path: shown.append((title, body, path)), schedule=t.schedule, folder="D:\\dl")
    return b, shown, t


def test_single_file_toast_immediately():
    b, shown, t = make()
    b.add("D:\\dl\\Documents\\report.pdf", "Documents")
    assert shown == [("report.pdf → Documents", "Sorted into Documents", "D:\\dl\\Documents\\report.pdf")]
    t.fire()
    assert len(shown) == 1


def test_three_files_individual():
    b, shown, t = make()
    for i in range(3):
        b.add(f"D:\\dl\\Images\\{i}.png", "Images")
    t.fire()
    assert len(shown) == 3


def test_more_than_three_batched_into_summary():
    b, shown, t = make()
    for i in range(5):
        b.add(f"D:\\dl\\Images\\{i}.png", "Images" if i < 3 else "Documents")
    assert len(shown) == 3  # first three shown right away, rest held
    t.fire()
    assert len(shown) == 4
    title, body, path = shown[-1]
    assert title == "5 files sorted"
    assert "Images 3" in body and "Documents 2" in body
    assert path == "D:\\dl"


def test_window_resets_after_flush():
    b, shown, t = make()
    for i in range(5):
        b.add(f"D:\\dl\\Images\\{i}.png", "Images")
    t.fire()
    b.add("D:\\dl\\Images\\new.png", "Images")
    assert shown[-1][0] == "new.png → Images"
