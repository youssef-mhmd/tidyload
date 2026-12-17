import threading
import uuid

from download_sorter.singleinstance import SingleInstance


def test_second_instance_detected_and_signals_first():
    name = f"TidyLoadTest-{uuid.uuid4().hex}"
    shown = threading.Event()
    first = SingleInstance(name)
    assert first.acquire()
    first.listen(shown.set)
    second = SingleInstance(name)
    assert not second.acquire()
    second.signal_existing()
    assert shown.wait(2)
    second.close()
    first.close()
    third = SingleInstance(name)
    assert third.acquire()
    third.close()
