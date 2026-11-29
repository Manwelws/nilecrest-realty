import pytest

from run import main, verify_frontend_dist


def test_verify_frontend_dist_raises_when_missing(tmp_path):
    missing = tmp_path / "frontend" / "dist" / "index.html"
    with pytest.raises(FileNotFoundError, match="pnpm run build"):
        verify_frontend_dist(missing)


def test_run_main_exits_with_error_if_frontend_dist_missing(tmp_path, capsys):
    missing = tmp_path / "dist" / "index.html"
    exit_code = main(argv=[], dist_index_path=missing)
    assert exit_code == 1
    captured = capsys.readouterr()
    assert "pnpm run build" in captured.err


def test_run_main_runs_init_db_checks_connectivity_and_starts_uvicorn(tmp_path):
    dist_index = tmp_path / "dist" / "index.html"
    dist_index.parent.mkdir(parents=True)
    dist_index.write_text("<html></html>", encoding="utf-8")

    events = []

    class FakeCursor:
        def execute(self, sql):
            events.append(("execute", sql))

        def fetchone(self):
            return (1,)

        def close(self):
            pass

    class FakeConn:
        def cursor(self):
            return FakeCursor()

        def close(self):
            events.append(("close",))

    def fake_init_db(*, reset=False):
        events.append(("init_db", reset))
        return {"status": "initialized"}

    def fake_conn_factory():
        events.append(("connect",))
        return FakeConn()

    def fake_uvicorn_run(app_path, *, host, port):
        events.append(("uvicorn", app_path, host, port))

    exit_code = main(
        argv=["--init-db"],
        dist_index_path=dist_index,
        init_db_fn=fake_init_db,
        conn_factory=fake_conn_factory,
        uvicorn_run_fn=fake_uvicorn_run,
        env={"APP_HOST": "0.0.0.0", "APP_PORT": "9000"},
    )

    assert exit_code == 0
    assert ("init_db", False) in events
    assert ("connect",) in events
    assert ("execute", "SELECT 1") in events
    assert ("uvicorn", "backend.app.main:app", "0.0.0.0", 9000) in events
