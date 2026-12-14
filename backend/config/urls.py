"""Public backend routes for the Next.js application and Django administration."""

from django.contrib import admin
from django.urls import include, path, re_path

from tasks.api import frontend_redirect

urlpatterns = [
    path("api/", include("tasks.api_urls")),
    path("admin/", admin.site.urls),
    # Retired HTML routes must be 404, never forwarded to the Next.js catch-all.
    re_path(r"^(?P<path>(?!(?:api|legacy)(?:/|$)).*)$", frontend_redirect, name="frontend"),
]
